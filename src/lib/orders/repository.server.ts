import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { StockError } from '@/lib/inventory/errors';
import { orderStockLines } from '@/lib/inventory/orderStockLines';
import { orderCode, orderStockLog } from '@/lib/inventory/stockHistory';
import { ORDER_CPF_FIELD } from '@/lib/orders/couponUsage';
import { custosRef, pagoPorFora } from '@/lib/orders/custosInternos';
import { timelineNoPedido } from '@/lib/orders/gravarTimeline';
import { orderCpfHash } from '@/lib/orders/placeOrder';
import { NO_RELEASE, prepareReservationRelease } from '@/lib/orders/releaseReservation';
import { maxReservedUnits, reservedUnitsMessage } from '@/lib/orders/reservedUnits';
import { pendingUnitsInTx } from '@/lib/orders/reservedUnitsTx';
import { withdrawalBlockReason } from '@/lib/orders/withdrawal';
import { COLLECTIONS } from '@/lib/platform/collections';
import { custosTrocaRef } from '@/lib/returns/custosTroca';
import { getSettings } from '@/lib/settings/settings';
import { isManualDispatch, isValidTrackingCodeFor, type CarrierKey } from '@/lib/shipping/carriers';
import type { Order } from '@/types';

/**
 * Acesso a dados dos pedidos usado pelas rotas de /api/orders. As rotas
 * validam a entrada, chamam daqui e respondem; leituras, escritas e
 * transações ficam aqui, com as mesmas consultas e a mesma ordem de antes.
 */

export const orderDoc = (orderId: string) => adminDb.collection(COLLECTIONS.orders).doc(orderId);

export const getOrderSnap = (orderId: string) => orderDoc(orderId).get();

const inventoryDoc = (sku: string) => adminDb.collection(COLLECTIONS.inventory).doc(sku);

// ---------------------------------------------------------------------------
// admin-delete

const PAID_ACTIVE = new Set(['paid', 'preparing', 'shipped']);

interface StockEntry {
  order?: string;
  source?: string;
  type?: 'in' | 'out';
  quantity?: number;
}

export interface DeletedOrder {
  couponCode?: string;
  couponUid?: string;
  uberToCancel: { id: string; sandbox: boolean } | null;
  pecasDeVolta: boolean;
  items: unknown;
}

/**
 * Apaga o pedido e desfaz no estoque o efeito das movimentações dele, numa
 * transação. Lança Error('NOT_FOUND') ou Error('DISPATCHING').
 */
export async function deleteOrderWithStock(orderId: string): Promise<DeletedOrder> {
  const ref = orderDoc(orderId);
  const out: DeletedOrder = { uberToCancel: null, pecasDeVolta: false, items: undefined };
  await adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('NOT_FOUND');
    const order = snap.data()!;
    const lockAt = (order.delivery as { dispatchLockAt?: number } | undefined)?.dispatchLockAt ?? 0;
    if (Date.now() - lockAt < 2 * 60_000) throw new Error('DISPATCHING');

    const delivered = order.status === 'delivered';
    out.items = order.items;
    out.pecasDeVolta = !delivered;
    const code = orderCode(orderId);
    const uberId = order.delivery?.uberDirectDeliveryId as string | undefined;
    out.uberToCancel =
      order.status === 'shipped' && uberId ? { id: uberId, sandbox: !!order.delivery?.uberSandbox } : null;
    // O uso do cupom já foi devolvido quando um pedido não pago foi
    // cancelado; nos outros casos, devolve agora.
    const couponReleased = order.status === 'cancelled' && !order.payment?.paidAt;
    out.couponCode = couponReleased ? undefined : (order.couponCode as string | undefined);
    out.couponUid = order.userId as string | undefined;

    // Quantidade do pedido por SKU (com a fronha trocada, se houver).
    const qtyBySku = new Map<string, number>();
    for (const l of orderStockLines(order.items)) {
      qtyBySku.set(l.sku, (qtyBySku.get(l.sku) ?? 0) + l.quantity);
    }
    const skus = [...qtyBySku.keys()];
    // Pago e ainda na loja ou a caminho: o estoque foi debitado.
    const debited = PAID_ACTIVE.has(order.status);
    const invRefs = skus.map(sku => inventoryDoc(sku));
    const invSnaps = await Promise.all(invRefs.map(r => tx.get(r)));

    invSnaps.forEach((inv, i) => {
      if (!inv.exists) return;
      const history = (inv.data()!.history ?? []) as StockEntry[];
      const mine = (e: StockEntry) => e.order === code && (e.source === 'online_sale' || e.source === 'order_cancel');
      const update: Record<string, unknown> = {};
      if (!delivered) {
        // Desfaz o líquido das movimentações do pedido (saída da venda
        // menos a volta do cancelamento) e some com elas do histórico.
        // Pedido de antes do histórico automático não tem movimentação
        // registrada: devolve pelo status.
        const net = history.some(mine)
          ? history.filter(mine).reduce((n, e) => n + (e.type === 'out' ? 1 : -1) * (e.quantity ?? 0), 0)
          : debited
            ? (qtyBySku.get(skus[i]) ?? 0)
            : 0;
        if (history.some(mine)) update.history = history.filter(e => !mine(e));
        if (net) update.quantity = FieldValue.increment(net);
      }
      // PIX em aberto: só reservado, libera a reserva.
      if (order.status === 'pending_payment') update.reserved = FieldValue.increment(-(qtyBySku.get(skus[i]) ?? 0));
      if (Object.keys(update).length) tx.update(invRefs[i], { ...update, updatedAt: FieldValue.serverTimestamp() });
    });

    tx.delete(ref);
    tx.delete(custosRef(ref));
  });
  return out;
}

/**
 * Rastro fora do pedido apagado: notificações do painel e trocas/devoluções
 * (cada troca leva junto os custos internos dela).
 */
export async function deleteOrderTrail(orderId: string) {
  const [notifs, returns] = await Promise.all([
    adminDb
      .collection(COLLECTIONS.notifications)
      .doc('seller')
      .collection('items')
      .where('orderId', '==', orderId)
      .get(),
    adminDb.collection(COLLECTIONS.returns).where('orderId', '==', orderId).get(),
  ]);
  const batch = adminDb.batch();
  notifs.docs.slice(0, 400).forEach(d => batch.delete(d.ref));
  returns.docs.slice(0, 40).forEach(d => {
    batch.delete(d.ref);
    batch.delete(custosTrocaRef(d.ref));
  });
  await batch.commit();
}

// ---------------------------------------------------------------------------
// refund

export type RefundClaim =
  | { error: string; status: number }
  | { kind: 'checkout' | 'transparent'; chargeId: string; sandbox: boolean; totalCents: number };

/**
 * Trava: marca "processing" na transação para dois cliques (ou duas abas)
 * não mandarem dois estornos.
 */
export function claimRefund(orderId: string): Promise<RefundClaim> {
  const ref = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { error: 'Pedido não encontrado', status: 404 } as const;
    const o = snap.data()!;
    const p = (o.payment ?? {}) as {
      method?: string;
      txId?: string;
      checkoutId?: string;
      paidAt?: unknown;
      lateCaptureTxId?: string;
      refundStatus?: string;
      confirmedManually?: boolean;
      confirmedManuallyBy?: string;
      abacateSandbox?: boolean;
      refundClaimAt?: number;
    };
    if (p.refundStatus === 'done') return { error: 'O estorno já foi feito.', status: 409 } as const;
    if (p.refundStatus === 'processing' && Date.now() - (p.refundClaimAt ?? 0) < 5 * 60_000) {
      return { error: 'Já existe um estorno em andamento para este pedido.', status: 409 } as const;
    }
    const late = !!p.lateCaptureTxId && !p.paidAt;
    if (!late && !(o.status === 'cancelled' && p.paidAt)) {
      return { error: 'Só dá para estornar um pedido pago que foi cancelado.', status: 400 } as const;
    }
    if (!late && pagoPorFora(p)) {
      return {
        error: 'Este pedido foi pago por fora da AbacatePay. Devolva pelo mesmo meio e marque como feito.',
        status: 400,
      } as const;
    }
    // Cartão no próprio site (card_) e PIX são cobranças transparentes;
    // cartão pela página da AbacatePay é um checkout (bill_).
    const transparentCard = p.method === 'card' && !!p.txId?.startsWith('card_');
    const kind = late
      ? p.lateCaptureTxId!.startsWith('bill_')
        ? ('checkout' as const)
        : ('transparent' as const)
      : p.method === 'card' && !transparentCard
        ? ('checkout' as const)
        : ('transparent' as const);
    const chargeId = late ? p.lateCaptureTxId! : kind === 'transparent' ? p.txId : p.checkoutId;
    if (!chargeId) return { error: 'Cobrança da AbacatePay não encontrada neste pedido.', status: 400 } as const;
    tx.update(ref, { 'payment.refundStatus': 'processing', 'payment.refundClaimAt': Date.now() });
    return { kind, chargeId, sandbox: !!p.abacateSandbox, totalCents: o.totalCents as number };
  });
}

/** Estorno recusado: o pedido volta a "pendente" e solta a trava. */
export async function releaseRefundClaim(orderId: string) {
  await orderDoc(orderId).update({ 'payment.refundStatus': 'pending', 'payment.refundClaimAt': FieldValue.delete() });
}

/**
 * Fecha o estorno feito. O webhook do estorno pode ter chegado antes e já
 * fechado o pedido (e avisado o cliente): devolve o pedido só para quem
 * fecha agora, que é quem manda o e-mail.
 */
export function closeRefund(orderId: string, uid: string, refundId: unknown, note: string) {
  const ref = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const o = snap.data();
    const already = (o?.payment as { refundStatus?: string } | undefined)?.refundStatus === 'done';
    tx.update(ref, {
      'payment.refundStatus': 'done',
      ...(already ? {} : { 'payment.refundedAt': FieldValue.serverTimestamp(), 'payment.refundedBy': uid }),
      'payment.refundId': refundId,
      'payment.refundClaimAt': FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineNoPedido(tx, ref, {
        status: 'cancelled',
        at: new Date().toISOString(),
        note,
      }),
    });
    return already ? null : (o ?? null);
  });
}

// ---------------------------------------------------------------------------
// refund-duplicate

const duplicateClaimKey = (chargeId: string) => `payment.duplicateRefundClaims.${chargeId}`;

/** Trava por cobrança: dois cliques (ou duas abas) não mandam dois estornos. */
export function claimDuplicateRefund(
  orderId: string,
  chargeId: string,
): Promise<{ error: string; status: number } | { sandbox: boolean }> {
  const ref = orderDoc(orderId);
  const claimKey = duplicateClaimKey(chargeId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { error: 'Pedido não encontrado', status: 404 } as const;
    const p = (snap.data()!.payment ?? {}) as {
      duplicateTxIds?: string[];
      duplicateRefundedTxIds?: string[];
      duplicateRefundClaims?: Record<string, number>;
      abacateSandbox?: boolean;
    };
    if (!(p.duplicateTxIds ?? []).includes(chargeId)) {
      return { error: 'Essa cobrança não é uma cobrança em dobro deste pedido.', status: 400 } as const;
    }
    if ((p.duplicateRefundedTxIds ?? []).includes(chargeId)) {
      return { error: 'Essa cobrança já foi estornada.', status: 409 } as const;
    }
    if (Date.now() - (p.duplicateRefundClaims?.[chargeId] ?? 0) < 5 * 60_000) {
      return { error: 'Já existe um estorno em andamento para essa cobrança.', status: 409 } as const;
    }
    tx.update(ref, { [claimKey]: Date.now() });
    return { sandbox: !!p.abacateSandbox };
  });
}

export async function releaseDuplicateRefundClaim(orderId: string, chargeId: string) {
  await orderDoc(orderId).update({ [duplicateClaimKey(chargeId)]: FieldValue.delete() });
}

/** Registra a cobrança em dobro estornada; devolve o pedido só para quem registrou agora. */
export function closeDuplicateRefund(orderId: string, chargeId: string, staff: string) {
  const ref = orderDoc(orderId);
  const claimKey = duplicateClaimKey(chargeId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const done = (
      (snap.data()?.payment as { duplicateRefundedTxIds?: string[] } | undefined)?.duplicateRefundedTxIds ?? []
    ).includes(chargeId);
    tx.update(ref, {
      [claimKey]: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
      // O aviso do estorno pode ter chegado antes e já registrado.
      ...(done
        ? {}
        : {
            'payment.duplicateRefundedTxIds': FieldValue.arrayUnion(chargeId),
            ...timelineNoPedido(tx, ref, {
              status: snap.data()?.status,
              at: new Date().toISOString(),
              note: `Cobrança em dobro estornada pela AbacatePay por ${staff} (id ${chargeId.slice(-8)}). O pedido continua pago.`,
            }),
          }),
    });
    return done ? null : (snap.data() ?? null);
  });
}

// ---------------------------------------------------------------------------
// mark-refunded

export async function markOrderRefunded(
  orderId: string,
  uid: string,
  staff: string,
  note: string | undefined,
): Promise<{ result: 'NOT_FOUND' | 'ALREADY' | 'NOTHING' | 'OK'; refunded: FirebaseFirestore.DocumentData | null }> {
  const ref = orderDoc(orderId);
  let refunded: FirebaseFirestore.DocumentData | null = null;
  const result = await adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return 'NOT_FOUND' as const;
    const order = snap.data()!;
    refunded = order;
    const payment = (order.payment ?? {}) as { paidAt?: unknown; lateCaptureTxId?: string; refundStatus?: string };
    if (payment.refundStatus === 'done') return 'ALREADY' as const;
    const owesRefund = order.status === 'cancelled' && !!payment.paidAt;
    if (!owesRefund && !payment.lateCaptureTxId) return 'NOTHING' as const;
    const at = new Date().toISOString();
    tx.update(ref, {
      'payment.refundStatus': 'done',
      'payment.refundedAt': FieldValue.serverTimestamp(),
      'payment.refundedBy': uid,
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineNoPedido(tx, ref, {
        status: order.status,
        at,
        note: `Estorno feito, registrado por ${staff}${note ? ` · ${note}` : ''}`,
      }),
    });
    return 'OK' as const;
  });
  return { result, refunded };
}

// ---------------------------------------------------------------------------
// tracking-code

export function correctTrackingCode(orderId: string, code: string) {
  const ref = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return 'NOT_FOUND' as const;
    const order = snap.data()!;
    if (order.status !== 'shipped') return 'NOT_SHIPPED' as const;
    const carrier = (order.delivery?.carrier ?? order.selectedShipping?.carrier ?? '') as CarrierKey;
    if (!isManualDispatch(carrier)) return 'NOT_MANUAL' as const;
    if (!isValidTrackingCodeFor(carrier, code)) return 'INVALID' as const;
    const previous = order.delivery?.trackingCode as string | undefined;
    if (previous === code) return 'OK' as const;
    tx.update(ref, {
      'delivery.trackingCode': code,
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineNoPedido(tx, ref, {
        status: 'shipped',
        at: new Date().toISOString(),
        note: `Código de rastreio corrigido${previous ? ` (era ${previous})` : ''}`,
      }),
    });
    return 'OK' as const;
  });
}

// ---------------------------------------------------------------------------
// cancel (cliente)

/**
 * Transação: lê e escreve o status atomicamente. Sem isso, o pagamento
 * confirmado pelo webhook poderia chegar entre o get() e o update(), o
 * cliente cancelaria um pedido que acabou de ser pago, e reserved seria
 * decrementado duas vezes. Lança Error('NOT_FOUND' | 'FORBIDDEN' |
 * 'NOT_CANCELLABLE').
 */
export function cancelOrderByCustomer(orderId: string, uid: string): Promise<FirebaseFirestore.DocumentData> {
  const ref = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('NOT_FOUND');
    const data = snap.data()!;
    if (data.userId !== uid) throw new Error('FORBIDDEN');
    if (data.status !== 'pending_payment' && data.status !== 'payment_expired') throw new Error('NOT_CANCELLABLE');

    // Só pending_payment ainda tem reserva (payment_expired já foi liberado
    // pelo webhook). Liberada aqui dentro, junto com o status; antes era
    // um update sem await fora da transação, que podia se perder.
    const release = data.status === 'pending_payment' ? await prepareReservationRelease(tx, data.items) : NO_RELEASE;

    const now = new Date().toISOString();
    tx.update(ref, {
      status: 'cancelled',
      cancelledAt: now,
      updatedAt: now,
      timeline: FieldValue.arrayUnion({ status: 'cancelled', at: now, note: 'Cancelado pelo cliente' }),
    });
    release();
    return data;
  });
}

// ---------------------------------------------------------------------------
// confirm-received

export class ConfirmReceivedError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Leitura e escrita na mesma transação: concorrendo com o painel ou com o
 * webhook da Uber, o pedido virava "entregue" duas vezes e o cliente
 * recebia dois e-mails.
 */
export function confirmOrderReceived(orderId: string, uid: string): Promise<Order> {
  const ref = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new ConfirmReceivedError(404, 'Pedido não encontrado');
    const current = { id: snap.id, ...snap.data() } as Order;
    if (current.userId !== uid) throw new ConfirmReceivedError(403, 'Sem permissão');
    if (current.status !== 'shipped') {
      throw new ConfirmReceivedError(
        400,
        current.status === 'delivered'
          ? 'Este pedido já está marcado como entregue.'
          : 'Este pedido ainda não foi despachado.',
      );
    }
    if (current.delivery?.carrier === 'pickup') {
      throw new ConfirmReceivedError(400, 'Pedidos de retirada na loja são confirmados pelo vendedor no balcão.');
    }
    const now = new Date().toISOString();
    tx.update(ref, {
      status: 'delivered',
      updatedAt: FieldValue.serverTimestamp(),
      'delivery.deliveredAt': FieldValue.serverTimestamp(),
      timeline: FieldValue.arrayUnion({ status: 'delivered', at: now, note: 'Confirmado pelo cliente' }),
    });
    return current;
  });
}

// ---------------------------------------------------------------------------
// desistir

export type WithdrawalResult =
  { error: string; status: number } | { order: FirebaseFirestore.DocumentData; already: boolean };

/** Marca o pedido com o pedido de desistência do cliente (o envio fica travado). */
export function requestWithdrawal(orderId: string, uid: string, at: string): Promise<WithdrawalResult> {
  const ref = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const order = snap.data();
    if (!order || order.userId !== uid) return { error: 'Pedido não encontrado', status: 404 };
    const blocked = withdrawalBlockReason(order.status as string);
    if (blocked) return { error: blocked, status: 409 };
    if ((order.cancelRequest as { at?: string } | undefined)?.at) return { order, already: true };
    tx.update(ref, {
      cancelRequest: { at },
      updatedAt: FieldValue.serverTimestamp(),
      timeline: FieldValue.arrayUnion({
        status: 'cancel_requested',
        at,
        note: 'Cliente pediu para desistir da compra',
      }),
    });
    return { order, already: false };
  });
}

/** Tira a marca de desistência: o cliente (ou a equipe, a pedido dele) mantém o pedido. */
export function keepOrder(
  orderId: string,
  uid: string,
  staff: boolean,
  at: string,
): Promise<{ error: string; status: number } | { ok: boolean }> {
  const ref = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const order = (await tx.get(ref)).data();
    if (!order || (order.userId !== uid && !staff)) return { error: 'Pedido não encontrado', status: 404 };
    if (order.status === 'cancelled') return { error: 'O pedido já foi cancelado.', status: 409 };
    if (!(order.cancelRequest as { at?: string } | undefined)?.at) return { ok: true };
    tx.update(ref, {
      cancelRequest: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
      timeline: FieldValue.arrayUnion({
        status: 'cancel_withdrawn',
        at,
        note: order.userId === uid ? 'Cliente quer manter o pedido' : 'Equipe manteve o pedido, a pedido do cliente',
      }),
    });
    return { ok: true };
  });
}

// ---------------------------------------------------------------------------
// admin-cancel

// Statuses que ainda não tiveram o estoque debitado (só reservado)
const PENDING_STATUSES = new Set(['pending_payment']);
// Statuses sem reserva nem débito ativo (PIX expirou, reserva já liberada)
const NO_STOCK_STATUSES = new Set(['payment_expired']);

interface CancelledByStaff {
  userId?: string;
  items?: unknown;
  totalCents?: number;
  wasPaid: boolean;
  emTransito?: boolean;
  byCustomer?: boolean;
}

export interface StaffCancelResult {
  unpaidCouponCode?: string;
  /** Frete já creditado na caixa de frete quando o pedido foi pago. */
  shippingToReverse: number;
  uberToCancel: { id: string; sandbox: boolean } | null;
  /** Etiqueta dos Correios ainda não postada: cancela depois do commit. */
  prePostagemToCancel: { id: string; codigoObjeto: string } | null;
  /** Dados pro e-mail ao cliente, enviado só depois do commit. */
  cancelled: CancelledByStaff | null;
  /** Produto da página de pagamento de um pedido nunca pago: arquiva depois. */
  unpaidPayment: unknown;
  /** Peças devolvidas ao estoque agora: as bipadas no pacote voltam também. */
  pecasDeVolta: boolean;
}

/**
 * Cancela pelo painel numa transação: relê o status na hora de escrever e
 * devolve, libera ou segura o estoque conforme o status. Lança
 * Error('NOT_FOUND' | 'ALREADY_CANCELLED' | 'DELIVERED' | 'DISPATCHING').
 */
export async function cancelOrderByStaff(orderId: string, reason: string, now: string): Promise<StaffCancelResult> {
  const ref = orderDoc(orderId);
  const out: StaffCancelResult = {
    shippingToReverse: 0,
    uberToCancel: null,
    prePostagemToCancel: null,
    cancelled: null,
    unpaidPayment: undefined,
    pecasDeVolta: false,
  };
  await adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('NOT_FOUND');
    const order = snap.data()!;
    if (order.status === 'cancelled') throw new Error('ALREADY_CANCELLED');
    if (order.status === 'delivered') throw new Error('DELIVERED');
    // Motoboy sendo chamado agora: espera o despacho terminar pra não
    // cancelar no meio e deixar uma corrida órfã.
    const lockAt = (order.delivery as { dispatchLockAt?: number } | undefined)?.dispatchLockAt ?? 0;
    if (Date.now() - lockAt < 2 * 60_000) throw new Error('DISPATCHING');

    // pending_payment: só reservado, libera a reserva.
    // payment_expired: o webhook já liberou a reserva, não mexe no estoque
    //   (antes caía no ramo "pago" e SOMAVA quantity, inflando o estoque).
    // paid/preparing/shipped: quantity já foi debitado, devolve.
    // shipped pelos Correios/Jadlog: o pacote está na estrada, as peças não
    //   estão na loja. Devolver agora deixava vender o que ainda não voltou;
    //   o estoque volta quando a equipe marca a chegada (repor-estoque).
    const inTransit = order.status === 'shipped' && isManualDispatch((order.delivery?.carrier ?? '') as CarrierKey);
    const mode = PENDING_STATUSES.has(order.status)
      ? 'release'
      : NO_STOCK_STATUSES.has(order.status)
        ? 'none'
        : inTransit
          ? 'await_return'
          : 'restock';
    const paid = mode === 'restock' || mode === 'await_return';
    out.pecasDeVolta = mode === 'restock';

    // Corrida da Uber em andamento: cancela depois do commit. Sem isso o
    // motoboy seguia com o pacote de um pedido já cancelado e o estoque
    // já devolvido.
    const uberId = order.delivery?.uberDirectDeliveryId as string | undefined;
    out.uberToCancel =
      order.status === 'shipped' && uberId ? { id: uberId, sandbox: !!order.delivery?.uberSandbox } : null;

    const pre = (order.delivery as { prePostagem?: { id: string; codigoObjeto: string } } | undefined)?.prePostagem;
    out.prePostagemToCancel = pre && order.status !== 'shipped' ? { id: pre.id, codigoObjeto: pre.codigoObjeto } : null;

    // Cliente desistiu pelo site: o cancelamento é a pedido dele.
    const byCustomer = !!(order.cancelRequest as { at?: string } | undefined)?.at;
    const note = byCustomer && reason === 'Cancelado pelo lojista' ? 'Cancelado a pedido do cliente' : reason;
    out.cancelled = {
      userId: order.userId as string | undefined,
      items: order.items,
      totalCents: order.totalCents as number | undefined,
      wasPaid: paid,
      emTransito: order.status === 'shipped',
      byCustomer,
    };

    // Pedido que nunca foi pago devolve o uso do cupom (fora da transação).
    out.unpaidCouponCode = paid ? undefined : (order.couponCode as string | undefined);
    out.unpaidPayment = paid ? undefined : order.payment;
    out.shippingToReverse = paid ? ((order.shippingCents as number | undefined) ?? 0) : 0;

    const lines = mode === 'none' || mode === 'await_return' ? [] : orderStockLines(order.items);
    const invRefs = lines.map(l => inventoryDoc(l.sku));
    const invSnaps = await Promise.all(invRefs.map(r => tx.get(r)));

    tx.update(ref, {
      status: 'cancelled',
      cancelledAt: now,
      updatedAt: FieldValue.serverTimestamp(),
      // Pedido pago: fica marcado como estorno pendente até o lojista
      // confirmar no painel que devolveu o dinheiro.
      ...(paid ? { 'payment.refundStatus': 'pending' } : {}),
      ...(mode === 'await_return' ? { restockPending: true } : {}),
      ...timelineNoPedido(
        tx,
        ref,
        { status: 'cancelled', at: now, note },
        ...(mode === 'await_return'
          ? [
              {
                status: 'cancelled',
                at: now,
                note: 'O pacote já estava com a transportadora: as peças voltam ao estoque quando ele chegar de volta na loja.',
              },
            ]
          : []),
      ),
    });

    for (let i = 0; i < lines.length; i++) {
      if (!invSnaps[i].exists) continue;
      tx.update(
        invRefs[i],
        mode === 'release'
          ? { reserved: FieldValue.increment(-lines[i].quantity), updatedAt: FieldValue.serverTimestamp() }
          : {
              quantity: FieldValue.increment(lines[i].quantity),
              history: FieldValue.arrayUnion(orderStockLog(orderId, 'order_cancel', lines[i].quantity, i, now)),
              updatedAt: FieldValue.serverTimestamp(),
            },
      );
    }
  });
  return out;
}

// ---------------------------------------------------------------------------
// delete-cancelled

/** Todos os cancelados, só com os campos que o filtro da limpeza usa. */
export function listCancelledOrdersForCleanup() {
  return adminDb
    .collection(COLLECTIONS.orders)
    .where('status', '==', 'cancelled')
    .select('payment.paidAt', 'payment.lateCaptureTxId', 'payment.refundStatus', 'updatedAt', 'createdAt')
    .get();
}

/**
 * Apaga pedidos com o documento de custos de cada um. Firestore batch
 * suporta até 500 operações por vez (cada pedido são duas).
 */
export async function deleteOrdersWithCosts(docs: FirebaseFirestore.QueryDocumentSnapshot[]): Promise<number> {
  const BATCH_SIZE = 250;
  let deleted = 0;
  for (let i = 0; i < docs.length; i += BATCH_SIZE) {
    const batch = adminDb.batch();
    docs.slice(i, i + BATCH_SIZE).forEach(d => {
      batch.delete(d.ref);
      batch.delete(custosRef(d.ref));
    });
    await batch.commit();
    deleted += Math.min(BATCH_SIZE, docs.length - i);
  }
  return deleted;
}

// ---------------------------------------------------------------------------
// regenerate-pix

/** Pedidos do cliente aguardando pagamento, até o teto. */
export function countPendingOrdersOf(uid: string, limit: number) {
  return adminDb
    .collection(COLLECTIONS.orders)
    .where('userId', '==', uid)
    .where('status', '==', 'pending_payment')
    .limit(limit)
    .get();
}

export function getInventorySnaps(skus: string[]) {
  return Promise.all(skus.map(sku => inventoryDoc(sku).get()));
}

/** Passaria do teto de peças reservadas por cliente (ver reservedUnits). */
export class ReservedUnitsError extends Error {}

interface ReactivateLimits {
  unitLimit: number;
  cpfHashes: Array<string | null>;
}

/**
 * Grava o PIX novo. Transação: relê o status (o webhook pode ter
 * confirmado o pagamento do QR antigo enquanto este PIX era gerado) e, se o
 * PIX tinha expirado, reserva o estoque de novo de forma atômica. Lança
 * StockError ou ReservedUnitsError.
 */
export async function saveRegeneratedPix(params: {
  orderId: string;
  uid: string;
  stockLines: Array<{ sku: string; quantity: number }>;
  orderUnits: number;
  limits: ReactivateLimits;
  pix: { id?: string; brCode?: string; brCodeBase64?: string; expiresAt?: string };
  nowIso: string;
}) {
  const { orderId, uid, stockLines, orderUnits, limits, pix, nowIso } = params;
  const ref = orderDoc(orderId);
  await adminDb.runTransaction(async tx => {
    const fresh = await tx.get(ref);
    const freshStatus = fresh.data()?.status;
    if (freshStatus !== 'pending_payment' && freshStatus !== 'payment_expired') {
      throw new StockError('Este pedido mudou de status. Atualize a página.');
    }

    if (freshStatus === 'payment_expired') {
      const invRefs = stockLines.map(l => inventoryDoc(l.sku));
      const invSnaps = await Promise.all(invRefs.map(r => tx.get(r)));
      // Vencido só agora (entre a leitura e aqui): o teto não tinha sido lido.
      if (!limits.unitLimit) {
        const [settings, profileHash] = await Promise.all([getSettings(), orderCpfHash(uid)]);
        limits.unitLimit = maxReservedUnits(settings.maxReservedUnitsPerCustomer);
        const orderHash = fresh.data()?.[ORDER_CPF_FIELD];
        limits.cpfHashes = [profileHash, typeof orderHash === 'string' ? orderHash : null];
      }
      const pending = await pendingUnitsInTx(tx, uid, limits.cpfHashes, orderId);
      if (pending.units + orderUnits > limits.unitLimit) {
        throw new ReservedUnitsError(
          reservedUnitsMessage(limits.unitLimit, pending.units, orderUnits, pending.otherAccountUnits),
        );
      }
      for (let i = 0; i < stockLines.length; i++) {
        const inv = invSnaps[i].data();
        if (!inv || (inv.quantity ?? 0) - (inv.reserved ?? 0) < stockLines[i].quantity) {
          throw new StockError('Um dos itens deste pedido não tem mais estoque. Faça um novo pedido.');
        }
      }
      pending.lock();
      for (let i = 0; i < stockLines.length; i++) {
        tx.update(invRefs[i], {
          reserved: FieldValue.increment(stockLines[i].quantity),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    tx.update(ref, {
      status: 'pending_payment',
      'payment.txId': pix.id,
      'payment.pixQrCode': pix.brCodeBase64,
      'payment.pixCopyPaste': pix.brCode,
      'payment.expiresAt': pix.expiresAt ? new Date(pix.expiresAt) : null,
      updatedAt: nowIso,
      timeline: FieldValue.arrayUnion({
        status: 'payment_initiated',
        at: nowIso,
        note: 'Novo PIX gerado pelo cliente',
      }),
    });
  });
}

// ---------------------------------------------------------------------------
// reembolso de corrida da Uber (painel)

/** Pedido e custos internos dele (que o cliente não lê), lidos juntos. */
export function getOrderWithInternalCosts(orderId: string) {
  const ref = orderDoc(orderId);
  return Promise.all([ref.get(), custosRef(ref).get()]);
}

/** Registra nos custos do pedido um pedido de reembolso feito à Uber. */
export async function appendUberRefundRequest(orderId: string, entry: Record<string, unknown>) {
  await custosRef(orderDoc(orderId)).set({ uberRefundRequests: FieldValue.arrayUnion(entry) }, { merge: true });
}

// ---------------------------------------------------------------------------
// rotinas (cron)

/** Coleção de pedidos, para as varreduras em páginas das rotinas. */
export const ordersCollection = () => adminDb.collection(COLLECTIONS.orders);

/** Pedidos ainda não pagos (pendentes e com PIX vencido). */
export const listUnpaidOrders = () =>
  ordersCollection().where('status', 'in', ['pending_payment', 'payment_expired']).get();

/**
 * Cancela o pedido não pago, relendo o status na transação (o webhook pode
 * ter confirmado o pagamento no meio da rodada). Só pending_payment ainda
 * tem reserva: liberada na mesma transação. false se o pedido mudou.
 */
export function cancelUnpaidOrder(orderId: string, nowIso: string, note: string) {
  const ref = orderDoc(orderId);
  return adminDb.runTransaction(async (tx): Promise<false | 'release' | 'no-release'> => {
    const freshSnap = await tx.get(ref);
    if (!freshSnap.exists) return false;
    const freshOrder = freshSnap.data()!;
    if (freshOrder.status !== 'pending_payment' && freshOrder.status !== 'payment_expired') {
      // Mudou de status (pago, já cancelado, etc.) entre a leitura
      // inicial do cron e agora, não mexe em nada.
      return false;
    }

    // Reserva liberada na MESMA transação (antes era um update solto,
    // sem await, que podia se perder quando a instância encerrava).
    const releaseStock = freshOrder.status === 'pending_payment';
    const release = releaseStock ? await prepareReservationRelease(tx, freshOrder.items) : NO_RELEASE;

    tx.update(ref, {
      status: 'cancelled',
      cancelledAt: nowIso,
      cancelledBy: 'cron',
      updatedAt: FieldValue.serverTimestamp(),
      timeline: FieldValue.arrayUnion({ status: 'cancelled', at: nowIso, note }),
    });
    release();
    return releaseStock ? 'release' : 'no-release';
  });
}

/**
 * Marca o lembrete de pagamento, relendo o pedido: duas rodadas ao mesmo
 * tempo não mandam o lembrete duas vezes, e o pedido pago no meio da rodada
 * não recebe "vai cancelar".
 */
export function claimCancellationWarning(orderId: string): Promise<boolean> {
  const ref = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const fresh = (await tx.get(ref)).data();
    if (!fresh || fresh.cancellationWarningSentAt) return false;
    if (fresh.status !== 'pending_payment' && fresh.status !== 'payment_expired') return false;
    tx.update(ref, {
      cancellationWarningSentAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return true;
  });
}
