import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { StockError } from '@/lib/inventory/errors';
import { orderStockLines } from '@/lib/inventory/orderStockLines';
import { orderCode } from '@/lib/inventory/stockHistory';
import { ORDER_CPF_FIELD } from '@/lib/orders/couponUsage';
import { costsRef } from '@/lib/orders/internalCosts';
import { LATE_PAYMENT_TEXT, latePaymentWaiting } from '@/lib/orders/latePayment';
import { orderCpfHash } from '@/lib/orders/pendingOrders';
import { NO_RELEASE, prepareReservationRelease } from '@/lib/orders/releaseReservation';
import { maxReservedUnits, reservedUnitsMessage } from '@/lib/orders/reservedUnits';
import { pendingUnitsInTx } from '@/lib/orders/reservedUnitsTx';
import { withdrawalBlockReason } from '@/lib/orders/withdrawal';
import { timelineOnOrder } from '@/lib/orders/writeTimeline';
import { COLLECTIONS } from '@/lib/platform/collections';
import { returnCostsRef } from '@/lib/returns/returnCosts';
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

export const inventoryDoc = (sku: string) => adminDb.collection(COLLECTIONS.inventory).doc(sku);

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
  /** Etiqueta dos Correios ainda não postada: cancela depois de apagar. */
  prePostagemId?: string;
  pecasDeVolta: boolean;
  items: unknown;
}

/**
 * Apaga o pedido e desfaz no estoque o efeito das movimentações dele, numa
 * transação. Lança Error('NOT_FOUND' | 'DISPATCHING' | 'PENDING_PAYMENT').
 */
export async function deleteOrderWithStock(orderId: string): Promise<DeletedOrder> {
  const ref = orderDoc(orderId);
  const out: DeletedOrder = { uberToCancel: null, pecasDeVolta: false, items: undefined };
  await adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('NOT_FOUND');
    const order = snap.data()!;
    // O PIX ou o cartão ainda pode ser pago: apagado, o dinheiro entrava sem pedido.
    if (order.status === 'pending_payment') throw new Error('PENDING_PAYMENT');
    const lockAt = (order.delivery as { dispatchLockAt?: number } | undefined)?.dispatchLockAt ?? 0;
    if (Date.now() - lockAt < 2 * 60_000) throw new Error('DISPATCHING');

    const delivered = order.status === 'delivered';
    out.items = order.items;
    out.pecasDeVolta = !delivered;
    const code = orderCode(orderId);
    const uberId = order.delivery?.uberDirectDeliveryId as string | undefined;
    out.uberToCancel =
      order.status === 'shipped' && uberId ? { id: uberId, sandbox: !!order.delivery?.uberSandbox } : null;
    const inStore = order.status !== 'shipped' && !delivered;
    out.prePostagemId = inStore ? (order.delivery?.prePostagem?.id as string | undefined) : undefined;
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
        let net = debited ? (qtyBySku.get(skus[i]) ?? 0) : 0;
        if (history.some(mine)) {
          net = history.filter(mine).reduce((n, e) => n + (e.type === 'out' ? 1 : -1) * (e.quantity ?? 0), 0);
        }
        if (history.some(mine)) update.history = history.filter(e => !mine(e));
        if (net) update.quantity = FieldValue.increment(net);
      }
      if (Object.keys(update).length) tx.update(invRefs[i], { ...update, updatedAt: FieldValue.serverTimestamp() });
    });

    tx.delete(ref);
    tx.delete(costsRef(ref));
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
    batch.delete(returnCostsRef(d.ref));
  });
  await batch.commit();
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
      ...timelineOnOrder(tx, ref, {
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
export function cancelOrderByCustomer(
  orderId: string,
  uid: string,
  note = 'Cancelado pelo cliente',
): Promise<FirebaseFirestore.DocumentData> {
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
      timeline: FieldValue.arrayUnion({ status: 'cancelled', at: now, note }),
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
      batch.delete(costsRef(d.ref));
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
    // O pagamento do PIX vencido chegou enquanto este era gerado.
    if (latePaymentWaiting(fresh.data()?.payment)) throw new StockError(LATE_PAYMENT_TEXT);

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
  return Promise.all([ref.get(), costsRef(ref).get()]);
}

/** Registra nos custos do pedido um pedido de reembolso feito à Uber. */
export async function appendUberRefundRequest(orderId: string, entry: Record<string, unknown>) {
  await costsRef(orderDoc(orderId)).set({ uberRefundRequests: FieldValue.arrayUnion(entry) }, { merge: true });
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
    if (latePaymentWaiting(freshOrder.payment)) return false;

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
