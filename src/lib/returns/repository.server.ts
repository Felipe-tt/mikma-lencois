import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { expandStockLines } from '@/lib/inventory/orderStockLines';
import { costsRef } from '@/lib/orders/custosInternos';
import { timelineOnOrder } from '@/lib/orders/gravarTimeline';
import { orderDoc } from '@/lib/orders/repository.server';
import { COLLECTIONS } from '@/lib/platform/collections';
import { pickupWithCosts, returnCostsRef } from '@/lib/returns/custosTroca';
import { abacateCharge, previousFullRefund, orderCap, refundAmount, type RefundOrder } from '@/lib/returns/estorno';
import { exchangePaidCredit, type ReshipShipping } from '@/lib/returns/reenvio';
import type { UberPickup } from '@/lib/returns/returnSteps';
import type { ReturnCosts } from '@/lib/returns/types';
import type { ReverseShipmentInfo } from '@/lib/shipping/correiosReversa';
import { formatCurrency } from '@/lib/utils/format';
import type { Order, OrderItem, ReturnRequest } from '@/types';

export const returnDoc = (returnId: string) => adminDb.collection(COLLECTIONS.returns).doc(returnId);

/** Trocas e devoluções de um pedido (poucas por pedido, sem índice composto). */
export const listReturnsOfOrder = (orderId: string) =>
  adminDb.collection(COLLECTIONS.returns).where('orderId', '==', orderId).get();

/**
 * Cria a troca pedida pelo cliente se o pedido ainda tem o mesmo número de
 * trocas lido antes: dois envios juntos (toque duplo, duas abas) passavam
 * os dois pela checagem e abriam duas trocas das mesmas peças, cada uma com
 * o seu estorno. Devolve o id criado, ou null se outra troca entrou antes.
 */
export async function createReturnIfUnchanged(
  orderId: string,
  previousSize: number,
  data: Record<string, unknown>,
): Promise<string | null> {
  const ref = adminDb.collection(COLLECTIONS.returns).doc();
  const created = await adminDb.runTransaction(async tx => {
    const existing = await tx.get(adminDb.collection(COLLECTIONS.returns).where('orderId', '==', orderId));
    if (existing.size !== previousSize) return false;
    tx.create(ref, data);
    return true;
  });
  return created ? ref.id : null;
}

// ---------------------------------------------------------------------------
// estorno de devolução (painel)

export type RefundVia = 'abacatepay' | 'pix' | 'fora';
export interface ReturnRefund {
  status: 'processando' | 'feito' | 'falhou';
  cents: number;
  via?: RefundVia;
  at?: string;
  claimAt?: number;
  by?: string;
  transferId?: string;
  receiptUrl?: string;
  sandbox?: boolean;
  motivo?: string;
}
type ReturnDoc = ReturnRequest & { estorno?: ReturnRefund; saldoCents?: number; pixTentativas?: number };
type ReturnOrder = RefundOrder & { userId?: string; status?: string };

/**
 * Trava na própria devolução: dois cliques não mandam dois estornos. Lê o
 * pedido e as outras trocas dele na mesma transação (teto por pedido).
 */
export function claimReturnRefund(returnId: string, uid: string, mode: 'abacatepay' | 'fora') {
  const retRef = returnDoc(returnId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(retRef);
    if (!snap.exists) return { error: 'Devolução não encontrada', status: 404 } as const;
    const d = { id: snap.id, ...snap.data() } as ReturnDoc;
    const exchangeWithCredit = d.type === 'troca' && (d.saldoCents ?? 0) < 0;
    if (d.type !== 'devolucao' && !exchangeWithCredit) {
      return { error: 'Esta troca não tem dinheiro a devolver.', status: 400 } as const;
    }
    if (d.status !== 'concluida') {
      return { error: 'Confirme que as peças chegaram (concluir) antes de devolver o dinheiro.', status: 409 } as const;
    }
    if (d.estorno?.status === 'feito') {
      return { error: 'O dinheiro desta devolução já foi devolvido.', status: 409 } as const;
    }
    if (d.estorno?.status === 'processando' && Date.now() - (d.estorno.claimAt ?? 0) < 5 * 60_000) {
      return { error: 'Já existe uma devolução de dinheiro em andamento.', status: 409 } as const;
    }
    const orderRef = orderDoc(d.orderId);
    const order = (await tx.get(orderRef)).data() as ReturnOrder | undefined;
    if (!order) return { error: 'Pedido não encontrado', status: 404 } as const;
    const amount = exchangeWithCredit ? { cents: -(d.saldoCents ?? 0), inteira: false } : refundAmount(order, d.items);
    // Estorno do total já feito: o desta devolução (tentativa sem resposta
    // que o aviso da AbacatePay fechou depois) só é registrado; outro qualquer
    // impede mandar mais dinheiro pela AbacatePay (o cliente já recebeu tudo).
    const previousRefunded = previousFullRefund(order.payment, returnId);
    if (previousRefunded === 'desta') {
      tx.update(retRef, {
        estorno: { status: 'feito', cents: amount.cents, via: 'abacatepay', at: new Date().toISOString(), by: uid },
        refundCents: amount.cents,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return {
        error: 'O estorno desta devolução já tinha sido confirmado pela AbacatePay. Ficou registrado agora.',
        status: 409,
      } as const;
    }
    if (previousRefunded === 'outro' && mode !== 'fora') {
      return {
        error:
          'O pagamento deste pedido já foi estornado por inteiro. Confira antes de devolver mais; se ainda faltar algo, devolva por fora e registre.',
        status: 409,
      } as const;
    }
    // Teto por pedido, lido na mesma transação: as outras trocas do pedido
    // com dinheiro devolvido ou a caminho mais esta não passam do total pago.
    const otherReturns = (await tx.get(adminDb.collection(COLLECTIONS.returns).where('orderId', '==', d.orderId))).docs
      .filter(o => o.id !== returnId)
      .map(o => o.data() as ReturnDoc);
    const cap = orderCap(order.totalCents, otherReturns, amount.cents);
    if (!cap.ok) {
      return {
        error:
          cap.restanteCents > 0
            ? `As outras devoluções deste pedido já somam quase o total pago: só faltam ${formatCurrency(cap.restanteCents)}, menos que os ${formatCurrency(amount.cents)} desta. Confira antes de devolver.`
            : 'O total pago neste pedido já foi devolvido em outras trocas ou devoluções. Confira antes de devolver de novo.',
        status: 409,
      } as const;
    }
    if (mode === 'fora') {
      return { d, order, valor: amount, via: 'fora' as RefundVia, cobranca: null, tentativa: 0 } as const;
    }

    const charge = abacateCharge(order.payment);
    const fullRefund = amount.inteira && !exchangeWithCredit && charge.ok && order.payment?.refundStatus !== 'done';
    // Tentativa anterior sem resposta (ainda "processando", trava vencida):
    // o PIX pode ter saído, então repete o mesmo externalId, que a AbacatePay
    // trata como a mesma transferência. Só uma falha confirmada (trava
    // liberada) abre um externalId novo; antes cada nova tentativa abria um,
    // e um PIX que tinha saído no timeout era pago de novo.
    const noResponse = d.estorno?.status === 'processando' && (d.pixTentativas ?? 0) > 0;
    const attempt = (d.pixTentativas ?? 0) + (fullRefund || noResponse ? 0 : 1);
    tx.update(retRef, {
      estorno: { status: 'processando', cents: amount.cents, claimAt: Date.now() },
      ...(fullRefund ? {} : { pixTentativas: attempt }),
    });
    if (fullRefund) {
      // Marca no pedido: o aviso do webhook não trata como estorno inesperado.
      tx.update(orderRef, { 'payment.refundStatus': 'processing', 'payment.refundForReturn': returnId });
      return { d, order, valor: amount, via: 'abacatepay' as RefundVia, cobranca: charge, tentativa: attempt } as const;
    }
    return { d, order, valor: amount, via: 'pix' as RefundVia, cobranca: null, tentativa: attempt } as const;
  });
}

/**
 * Solta a trava da devolução. Só desfaz a marca no pedido que esta
 * tentativa pôs: se o aviso da AbacatePay já fechou o estorno (de uma
 * tentativa anterior), o "done" fica.
 */
export async function releaseReturnRefund(returnId: string, orderId: string, via: RefundVia) {
  await returnDoc(returnId).update({ estorno: FieldValue.delete() });
  if (via === 'abacatepay') {
    const orderRef = orderDoc(orderId);
    await adminDb.runTransaction(async tx => {
      const p = (await tx.get(orderRef)).get('payment') as
        { refundStatus?: string; refundForReturn?: string } | undefined;
      if (p?.refundStatus !== 'processing' || p.refundForReturn !== returnId) return;
      tx.update(orderRef, {
        'payment.refundStatus': FieldValue.delete(),
        'payment.refundForReturn': FieldValue.delete(),
      });
    });
  }
}

/**
 * Registra o dinheiro devolvido na devolução e no pedido. O webhook do
 * estorno pode ter fechado o pedido antes (e avisado o cliente): devolve
 * false quando não é para avisar de novo.
 */
export function finishReturnRefund(params: {
  returnId: string;
  orderId: string;
  uid: string;
  cents: number;
  via: RefundVia;
  extra: Partial<ReturnRefund>;
  at: string;
  note: string;
}): Promise<boolean> {
  const { returnId, orderId, uid, cents, via, extra, at, note } = params;
  const retRef = returnDoc(returnId);
  const orderRef = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const o = (await tx.get(orderRef)).data();
    const alreadyDone = (o?.payment as { refundStatus?: string } | undefined)?.refundStatus === 'done';
    tx.update(retRef, {
      estorno: { status: 'feito', cents, via, at, by: uid, ...extra },
      refundCents: cents,
      updatedAt: FieldValue.serverTimestamp(),
    });
    const total = via === 'abacatepay';
    tx.update(orderRef, {
      ...(total
        ? {
            'payment.refundStatus': 'done',
            ...(alreadyDone ? {} : { 'payment.refundedAt': FieldValue.serverTimestamp(), 'payment.refundedBy': uid }),
            ...(extra.transferId ? { 'payment.refundId': extra.transferId } : {}),
          }
        : { 'payment.partialRefundCents': FieldValue.increment(cents) }),
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineOnOrder(tx, orderRef, {
        status: o?.status ?? 'delivered',
        at,
        note,
      }),
    });
    return !(total && alreadyDone);
  });
}

/**
 * PIX da devolução recusado depois pelo banco. Transação: duas abas
 * conferindo juntas descontavam o valor duas vezes do pedido. Só quem ainda
 * vê esta transferência como feita desconta.
 */
export function markReturnPixFailed(
  returnId: string,
  orderId: string,
  e: ReturnRefund,
  failed: ReturnRefund,
): Promise<ReturnRefund | null> {
  const ref = returnDoc(returnId);
  const orderRef = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const existing = (await tx.get(ref)).get('estorno') as ReturnRefund | undefined;
    if (existing?.status !== 'feito' || existing.transferId !== e.transferId) return existing ?? null;
    const order = await tx.get(orderRef);
    tx.update(ref, { estorno: failed, refundCents: FieldValue.delete() });
    if (order.exists) {
      tx.update(orderRef, {
        'payment.partialRefundCents': FieldValue.increment(-e.cents),
        ...timelineOnOrder(tx, orderRef, {
          status: 'delivered',
          at: new Date().toISOString(),
          note: `PIX da devolução (${formatCurrency(e.cents)}) recusado pelo banco do cliente`,
        }),
      });
    }
    return failed;
  });
}

export const getReturnSnap = (returnId: string) => returnDoc(returnId).get();

// ---------------------------------------------------------------------------
// reenvio da peça nova (painel)

export type ReturnWithReplacement = ReturnRequest & {
  defeito?: boolean;
  novos?: Array<OrderItem & { no: string }>;
  freteNovo?: ReshipShipping;
  freteCents?: number;
  saldoCents?: number;
  reenvioOrderId?: string;
};

/**
 * Uma transação só: confere a troca, reserva o estoque e cria o pedido da
 * peça nova (com os custos internos do frete fora do pedido).
 */
export function createReplacementOrder(returnId: string, orderId: string, now: string) {
  const retRef = returnDoc(returnId);
  const orderRef = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(retRef);
    if (!snap.exists) return { error: 'Troca não encontrada', status: 404 } as const;
    const t = { id: snap.id, ...snap.data() } as ReturnWithReplacement;
    const alreadyCreated = t.reenvioOrderId;
    if (alreadyCreated) {
      return { existe: alreadyCreated, saldo: t.saldoCents ?? 0, short: t.orderId.slice(-8).toUpperCase() } as const;
    }
    if (t.type !== 'troca' || !t.novos?.length || !t.freteNovo) {
      return { error: 'Esta troca não tem peça nova escolhida.', status: 400 } as const;
    }
    if (t.status !== 'aprovada') return { error: 'Aprove a troca antes.', status: 409 } as const;
    const original = (await tx.get(orderDoc(t.orderId))).data() as Order | undefined;
    if (!original) return { error: 'Pedido original não encontrado', status: 404 } as const;

    const items: OrderItem[] = t.novos.map(({ no: _no, ...it }) => it);
    const lines = expandStockLines(items);
    const invRefs = lines.map(l => adminDb.collection(COLLECTIONS.inventory).doc(l.sku));
    const invSnaps = invRefs.length ? await tx.getAll(...invRefs) : [];
    for (let i = 0; i < lines.length; i++) {
      const inv = invSnaps[i].data();
      if (inv && (inv.quantity ?? 0) - (inv.reserved ?? 0) < lines[i].quantity) {
        return {
          error: `Sem estoque da peça nova (${items.find(it => it.sku === lines[i].sku)?.productName ?? lines[i].sku}). Combine outra peça com o cliente.`,
          status: 409,
        } as const;
      }
    }
    lines.forEach((l, i) => {
      if (invSnaps[i].exists) {
        tx.update(invRefs[i], { reserved: FieldValue.increment(l.quantity), updatedAt: FieldValue.serverTimestamp() });
      }
    });

    const productsCents = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
    const shippingCents = t.freteCents ?? 0;
    const balance = t.saldoCents ?? 0;
    const totalCents = Math.max(0, balance);
    const f = t.freteNovo;
    const short = t.orderId.slice(-8).toUpperCase();
    // Quanto das peças devolvidas o cliente pagou de verdade: numa troca
    // desta peça depois, conta como pago (lib/returns/reenvio.ts).
    const returnedCents = (t.items ?? []).reduce(
      (s, i) => s + (original.items?.find(b => b.sku === i.sku)?.unitPrice ?? 0) * i.quantity,
      0,
    );
    const paidCreditCents = exchangePaidCredit(
      original as Parameters<typeof exchangePaidCredit>[0],
      returnedCents,
      balance,
    );
    tx.set(orderRef, {
      userId: original.userId,
      customerName: original.customerName ?? '',
      customerEmail: original.customerEmail ?? '',
      items,
      address: original.address,
      status: 'pending_payment',
      productsCents,
      shippingCents,
      // As peças devolvidas pagam a peça nova: entram como desconto.
      discountCents: productsCents + shippingCents - totalCents,
      totalCents,
      payment: {
        method: 'pix',
        abacateSandbox: !!(original.payment as { abacateSandbox?: boolean } | undefined)?.abacateSandbox,
      },
      delivery: {
        carrier: f.carrier,
        label: f.label,
        priceCents: shippingCents,
        estimatedDays: f.estimatedDays,
        uberSandbox: f.uberSandbox,
      },
      selectedShipping: {
        carrier: f.carrier,
        label: f.label,
        priceCents: shippingCents,
        estimatedDays: f.estimatedDays,
      },
      troca: { returnId, origemOrderId: t.orderId, aguardandoPecas: true, creditoPagoCents: paidCreditCents },
      timeline: [{ status: 'created', at: now, note: `Peça nova da troca do pedido #${short}` }],
      createdAt: now,
      updatedAt: now,
    });
    // Custo real do frete: fora do pedido, que o cliente lê (lib/orders/custosInternos.ts).
    tx.set(costsRef(orderRef), { realPriceCents: f.realPriceCents });
    tx.update(retRef, { reenvioOrderId: orderId, updatedAt: FieldValue.serverTimestamp() });
    return { criado: orderId, saldo: balance, short, items } as const;
  });
}

/** Peças da troca conferidas: libera o envio do pedido da peça nova. */
export async function releaseReplacementShipping(replacementOrderId: string) {
  const ref = orderDoc(replacementOrderId);
  const b = adminDb.batch();
  b.update(ref, {
    'troca.aguardandoPecas': false,
    updatedAt: FieldValue.serverTimestamp(),
    ...timelineOnOrder(b, ref, {
      status: 'paid',
      at: new Date().toISOString(),
      note: 'Peças da troca conferidas: liberado para envio',
    }),
  });
  await b.commit();
}

// ---------------------------------------------------------------------------
// coleta pela Uber (painel)

type ReturnPickup = UberPickup & { sandbox?: boolean; feeCents?: number; status?: string };

/** Coleta com o valor e o modo de teste dos custos internos (troca nova) ou dela mesma (antiga). */
export async function pickupWithReturnCosts(
  returnId: string,
  pickup: ReturnPickup | undefined,
): Promise<ReturnPickup | undefined> {
  if (!pickup) return undefined;
  const costs = (await returnCostsRef(returnDoc(returnId)).get()).data() as ReturnCosts | undefined;
  return pickupWithCosts(pickup, costs);
}

/**
 * Trava: dois cliques não chamam dois entregadores. Vence em 1 minuto.
 * Devolve o número da tentativa (a referência da corrida), 'existe' ou
 * 'chamando'.
 */
export function lockUberPickup(returnId: string) {
  const ref = returnDoc(returnId);
  return adminDb.runTransaction(async tx => {
    const cur = (await tx.get(ref)).data() as { coletaUber?: unknown; coletaLock?: number; coletaTentativas?: number };
    if (cur.coletaUber) return 'existe' as const;
    if ((cur.coletaLock ?? 0) > Date.now() - 60_000) return 'chamando' as const;
    // A referência da corrida só muda quando a anterior foi cancelada (pela
    // loja ou pela Uber) ou recusada pela Uber (4xx). Uma tentativa que caiu
    // sem resposta repete a mesma referência, para não chamar um segundo
    // entregador (e pagar duas vezes).
    const n = cur.coletaTentativas ?? 1;
    tx.update(ref, { coletaLock: Date.now(), coletaTentativas: n });
    return n;
  });
}

/** Solta a trava; `avancar` passa a próxima chamada para uma referência nova. */
export async function releasePickupLock(returnId: string, advance: boolean) {
  await returnDoc(returnId).update({
    coletaLock: FieldValue.delete(),
    ...(advance ? { coletaTentativas: FieldValue.increment(1) } : {}),
  });
}

/** Grava a corrida chamada e, à parte, o custo dela (que o cliente não lê). */
export async function saveUberPickup(returnId: string, uberPickup: ReturnPickup, costs: ReturnCosts) {
  const ref = returnDoc(returnId);
  const batch = adminDb.batch();
  batch.update(ref, {
    coletaUber: uberPickup,
    coletaLock: FieldValue.delete(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  batch.set(returnCostsRef(ref), costs);
  await batch.commit();
}

/**
 * Coleta cancelada: o cliente precisa receber o aviso de novo, a próxima
 * chamada usa uma referência nova e o custo da corrida sai junto.
 */
export async function clearUberPickup(returnId: string) {
  const ref = returnDoc(returnId);
  const batch = adminDb.batch();
  batch.update(ref, {
    coletaUber: FieldValue.delete(),
    'avisos.coleta': FieldValue.delete(),
    coletaTentativas: FieldValue.increment(1),
    updatedAt: FieldValue.serverTimestamp(),
  });
  batch.delete(returnCostsRef(ref));
  await batch.commit();
}

// ---------------------------------------------------------------------------
// código de devolução dos Correios (painel)

/** Trava: dois cliques não geram dois códigos. Vence em 1 minuto. */
export function lockReverseShipment(returnId: string) {
  const ref = returnDoc(returnId);
  return adminDb.runTransaction(async tx => {
    const cur = (await tx.get(ref)).data() as { reversa?: unknown; reversaLock?: number };
    if (cur.reversa) return 'existe';
    if ((cur.reversaLock ?? 0) > Date.now() - 60_000) return 'gerando';
    tx.update(ref, { reversaLock: Date.now() });
    return 'ok';
  });
}

export async function saveReverseShipment(returnId: string, reverse: ReverseShipmentInfo) {
  await returnDoc(returnId).update({
    reversa: reverse,
    reversaLock: FieldValue.delete(),
    updatedAt: FieldValue.serverTimestamp(),
  });
}

export async function releaseReverseShipmentLock(returnId: string) {
  await returnDoc(returnId).update({ reversaLock: FieldValue.delete() });
}

/** Código cancelado: um código novo depois manda o e-mail de novo ao cliente. */
export async function clearReverseShipment(returnId: string) {
  await returnDoc(returnId).update({
    reversa: FieldValue.delete(),
    'avisos.codigo': FieldValue.delete(),
    updatedAt: FieldValue.serverTimestamp(),
  });
}

/** Trocas aprovadas (até `limit`), para o rastreio das devoluções. */
export const listApprovedReturns = (limit: number) =>
  adminDb.collection(COLLECTIONS.returns).where('status', '==', 'aprovada').limit(limit).get();

export async function updateReturn(returnId: string, data: Record<string, unknown>) {
  await returnDoc(returnId).update(data);
}
