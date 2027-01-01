import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import type { EmailMoney } from '@/lib/email/layout';
import { adminDb } from '@/lib/firebase/admin';
import { orderStockLines } from '@/lib/inventory/orderStockLines';
import { orderStockLog } from '@/lib/inventory/stockHistory';
import { latePaymentWaiting } from '@/lib/orders/latePayment';
import { timelineOnOrder } from '@/lib/orders/writeTimeline';
import { owedOnCancel } from '@/lib/returns/refund';
import { isManualDispatch, type CarrierKey } from '@/lib/shipping/carriers';

import { inventoryDoc, orderDoc } from './repository.server';

// Cancelamento do pedido pela equipe: devolve o estoque e registra.

// ---------------------------------------------------------------------------
// admin-cancel

// Statuses que ainda não tiveram o estoque debitado (só reservado)
const PENDING_STATUSES = new Set(['pending_payment']);
// Statuses sem reserva nem débito ativo (PIX expirou, reserva já liberada)
const NO_STOCK_STATUSES = new Set(['payment_expired']);

type CancelledByStaff = {
  userId?: string;
  items?: unknown;
  totalCents?: number;
  troca?: { creditoPagoCents?: number; aguardandoPecas?: boolean };
  wasPaid: boolean;
  emTransito?: boolean;
  byCustomer?: boolean;
  /** O dinheiro já voltou antes (estorno direto na AbacatePay, contestação perdida). */
  refunded: boolean;
  /** Pagou com o PIX vencido: o dinheiro entrou, mesmo sem o pedido ter virado pago. */
  latePaid: boolean;
  payment?: { method?: string; cardFeeCents?: number };
} & EmailMoney;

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
    let mode: 'release' | 'none' | 'await_return' | 'restock' = inTransit ? 'await_return' : 'restock';
    if (PENDING_STATUSES.has(order.status)) mode = 'release';
    else if (NO_STOCK_STATUSES.has(order.status)) mode = 'none';
    const paid = mode === 'restock' || mode === 'await_return';
    const refunded = (order.payment as { refundStatus?: string } | undefined)?.refundStatus === 'done';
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
      troca: order.troca as CancelledByStaff['troca'],
      wasPaid: paid,
      emTransito: order.status === 'shipped',
      byCustomer,
      refunded,
      latePaid: latePaymentWaiting(order.payment),
      payment: order.payment as CancelledByStaff['payment'],
      productsCents: order.productsCents as number | undefined,
      shippingCents: order.shippingCents as number | undefined,
      pixDiscountCents: order.pixDiscountCents as number | undefined,
      couponDiscountCents: order.couponDiscountCents as number | undefined,
      discountCents: order.discountCents as number | undefined,
      couponCode: order.couponCode as string | undefined,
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
      // confirmar no painel que devolveu o dinheiro. Já devolvido continua
      // devolvido: voltar para pendente fazia a loja pagar duas vezes.
      // Troca sem diferença não cobrou nada: sem isto pedia "Devolva R$ 0,00".
      ...(paid && !refunded && (order.totalCents !== 0 || owedOnCancel(order) > 0)
        ? { 'payment.refundStatus': 'pending' }
        : {}),
      ...(mode === 'await_return' ? { restockPending: true } : {}),
      ...timelineOnOrder(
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
