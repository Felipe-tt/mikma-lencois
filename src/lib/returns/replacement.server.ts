import 'server-only';
import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { expandStockLines } from '@/lib/inventory/orderStockLines';
import { costsRef } from '@/lib/orders/internalCosts';
import { orderDoc } from '@/lib/orders/repository.server';
import { timelineOnOrder } from '@/lib/orders/writeTimeline';
import { COLLECTIONS } from '@/lib/platform/collections';
import { owedOnCancel } from '@/lib/returns/refund';
import { replacementState, type ReplacementState } from '@/lib/returns/replacementState';
import { exchangePaidCredit, type ReshipShipping } from '@/lib/returns/reship';
import type { Order, OrderItem, ReturnRequest } from '@/types';

import { returnDoc } from './repository.server';

// Pedido da peça nova de uma troca (painel).

export type ReturnWithReplacement = ReturnRequest & {
  defeito?: boolean;
  novos?: Array<OrderItem & { no: string }>;
  freteNovo?: ReshipShipping;
  freteCents?: number;
  saldoCents?: number;
  reenvioOrderId?: string;
  avisos?: Record<string, string>;
};

/**
 * Uma transação só: confere a troca, reserva o estoque e cria o pedido da
 * peça nova (com os custos internos do frete fora do pedido).
 * Vale de novo se o pedido anterior foi cancelado por falta de pagamento, e
 * também com a troca já concluída: o cliente ficava sem a peça nova e a loja
 * sem jeito de criar outro pedido.
 */
export function createReplacementOrder(returnId: string, orderId: string, now: string) {
  const retRef = returnDoc(returnId);
  const orderRef = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(retRef);
    if (!snap.exists) return { error: 'Troca não encontrada', status: 404 } as const;
    const t = { id: snap.id, ...snap.data() } as ReturnWithReplacement;
    const alreadyCreated = t.reenvioOrderId;
    const previous = alreadyCreated ? (await tx.get(orderDoc(alreadyCreated))).data() : undefined;
    if (alreadyCreated && !(previous && replacementState(previous) === 'venceu')) {
      return { existe: alreadyCreated, saldo: t.saldoCents ?? 0, short: t.orderId.slice(-8).toUpperCase() } as const;
    }
    if (t.type !== 'troca' || !t.novos?.length || !t.freteNovo) {
      return { error: 'Esta troca não tem peça nova escolhida.', status: 400 } as const;
    }
    const concluded = t.status === 'concluida';
    if (t.status !== 'aprovada' && !concluded) return { error: 'Aprove a troca antes.', status: 409 } as const;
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
    // desta peça depois, conta como pago (lib/returns/reship.ts).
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
      troca: { returnId, origemOrderId: t.orderId, aguardandoPecas: !concluded, creditoPagoCents: paidCreditCents },
      timeline: [{ status: 'created', at: now, note: `Peça nova da troca do pedido #${short}` }],
      createdAt: now,
      updatedAt: now,
    });
    // Custo real do frete: fora do pedido, que o cliente lê (lib/orders/internalCosts.ts).
    tx.set(costsRef(orderRef), { realPriceCents: f.realPriceCents });
    tx.update(retRef, {
      reenvioOrderId: orderId,
      // Pedido novo no lugar do que venceu: o aviso de pagamento sai de novo.
      ...(alreadyCreated ? { 'avisos.pagar': FieldValue.delete() } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { criado: orderId, saldo: balance, short, items, avisado: !!t.avisos?.aprovada } as const;
  });
}

/**
 * Peças da troca conferidas: libera o envio do pedido da peça nova. Falta o
 * cliente pagar: sai a trava, e o envio fica para depois do pagamento.
 * Vencido ou já em andamento: não mexe. Devolve a situação do pedido.
 */
export async function releaseReplacementShipping(replacementOrderId: string): Promise<ReplacementState> {
  const ref = orderDoc(replacementOrderId);
  const order = (await ref.get()).data();
  const state = order ? replacementState(order) : 'venceu';
  if (state === 'aguardando') {
    await ref.update({ 'troca.aguardandoPecas': false, updatedAt: FieldValue.serverTimestamp() });
  }
  // Peça nova cancelada antes de as antigas voltarem: agora o valor do pedido
  // anterior é do cliente de novo, e entra no "O que fazer agora".
  if (state === 'cancelado' && order) {
    const owed = owedOnCancel({ ...order, troca: { ...order.troca, aguardandoPecas: false } });
    await ref.update({
      'troca.aguardandoPecas': false,
      ...(owed > 0 && !order.payment?.refundStatus ? { 'payment.refundStatus': 'pending' } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  if (state !== 'pago') return state;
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
  return state;
}
