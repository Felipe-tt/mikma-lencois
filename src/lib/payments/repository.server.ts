import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { isExtraCharge } from '@/lib/orders/extraCharge';
import { timelineNoPedido } from '@/lib/orders/gravarTimeline';
import { orderDoc } from '@/lib/orders/repository.server';
import { COLLECTIONS } from '@/lib/platform/collections';

/**
 * Acesso a dados do pagamento usado pelas rotas de /api/payment: entregas
 * do webhook já processadas e o registro de estorno e contestação no
 * pedido. Mesmas consultas e transações que ficavam nas rotas.
 */

/** Id da entrega do webhook vira id de documento (só letras, números, _ e -). */
const webhookDeliveryDoc = (deliveryId: string) =>
  adminDb.collection(COLLECTIONS.webhookDeliveries).doc(deliveryId.replace(/[^\w-]/g, '_').slice(0, 120));

/** A entrega já foi processada (reenvio automático repete o mesmo id). */
export async function webhookDeliverySeen(deliveryId: string): Promise<boolean> {
  return (await webhookDeliveryDoc(deliveryId).get()).exists;
}

/** Marca a entrega processada. expireAt: o TTL do Firestore apaga depois de 3 dias. */
export async function markWebhookDelivered(deliveryId: string, event: string) {
  await webhookDeliveryDoc(deliveryId).set({
    event,
    at: FieldValue.serverTimestamp(),
    expireAt: new Date(Date.now() + 3 * 86_400_000),
  });
}

/**
 * Registra no pedido o estorno avisado pela AbacatePay. `order` vem só
 * quando este aviso fechou o estorno do pedido; `duplicateOrder`, quando
 * registrou agora o estorno da cobrança em dobro (o pedido segue pago).
 */
export async function recordChargeRefunded(
  orderId: string,
  chargeId: string,
  reason?: string,
): Promise<{ order: FirebaseFirestore.DocumentData | null; duplicateOrder: FirebaseFirestore.DocumentData | null }> {
  const ref = orderDoc(orderId);
  let duplicateOrder: FirebaseFirestore.DocumentData | null = null;
  const order = await adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const o = snap.data()!;
    // Estorno da cobrança paga em dobro (o painel manda estornar essa): o
    // pedido segue pago. Antes virava "estornado", com e-mail de reembolso
    // ao cliente e alerta de pedido estornado ainda ativo.
    if (isExtraCharge(o.payment, chargeId)) {
      const done = (
        (o.payment as { duplicateRefundedTxIds?: string[] } | undefined)?.duplicateRefundedTxIds ?? []
      ).includes(chargeId);
      if (!done) {
        tx.update(ref, {
          'payment.duplicateRefundedTxIds': FieldValue.arrayUnion(chargeId),
          updatedAt: FieldValue.serverTimestamp(),
          ...timelineNoPedido(tx, ref, {
            status: o.status,
            at: new Date().toISOString(),
            note: `Cobrança em dobro estornada (id ${chargeId.slice(-8)}). O pedido continua pago.`,
          }),
        });
        duplicateOrder = o;
      }
      return null;
    }
    if ((o.payment as { refundStatus?: string } | undefined)?.refundStatus === 'done') return null;
    tx.update(ref, {
      'payment.refundStatus': 'done',
      'payment.refundedAt': FieldValue.serverTimestamp(),
      'payment.refundedBy': 'abacatepay',
      'payment.refundChargeId': chargeId,
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineNoPedido(tx, ref, {
        status: o.status,
        at: new Date().toISOString(),
        note: `Estorno confirmado pela AbacatePay${reason && reason !== 'Refund completed' ? ` · ${reason.slice(0, 200)}` : ''}`,
      }),
    });
    return o;
  });
  return { order, duplicateOrder };
}

/**
 * Grava o estado da contestação no pedido. Devolve o pedido só quando o
 * estado mudou agora (quem chama manda os avisos).
 */
export function recordDisputeState(
  orderId: string,
  state: 'open' | 'won' | 'lost',
  label: string,
  reason: string | undefined,
  chargeId: string,
): Promise<FirebaseFirestore.DocumentData | null> {
  const ref = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const o = snap.data()!;
    // Mesmo estado já gravado (duas entregas chegando juntas, antes de uma
    // marcar webhook_deliveries): não repete a linha nem os avisos.
    const dispute = (o.payment as { dispute?: { state?: string; chargeId?: string } } | undefined)?.dispute;
    if (dispute?.state === state) return null;
    // Contestação da cobrança em dobro: perder devolve só ela, o pedido segue pago.
    const extra = isExtraCharge(o.payment, chargeId);
    // Perdida é final para a mesma cobrança: um aviso atrasado ou repetido
    // (reenvio de uma entrega que falhou antes) não a troca por aberta ou ganha.
    if (dispute?.state === 'lost' && dispute.chargeId === (extra ? chargeId : undefined)) return null;
    tx.update(ref, {
      'payment.dispute': {
        state,
        reason: (reason ?? '').slice(0, 300),
        at: new Date().toISOString(),
        ...(extra ? { chargeId } : {}),
      },
      ...(state === 'lost' && !extra
        ? {
            'payment.refundStatus': 'done',
            'payment.refundedAt': FieldValue.serverTimestamp(),
            'payment.refundedBy': 'contestacao',
          }
        : {}),
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineNoPedido(tx, ref, {
        status: o.status,
        at: new Date().toISOString(),
        note: `${label}${extra ? ` (cobrança em dobro, id ${chargeId.slice(-8)})` : ''}${reason && reason !== 'Dispute created' ? ` · ${reason.slice(0, 200)}` : ''}`,
      }),
    });
    return o;
  });
}

/** Cartão sem resposta imediata da AbacatePay: anota "em análise" no pedido. */
export async function noteCardProcessing(orderId: string, at: string) {
  const orderRef = orderDoc(orderId);
  const b = adminDb.batch();
  b.update(orderRef, {
    updatedAt: at,
    ...timelineNoPedido(b, orderRef, {
      status: 'payment_processing',
      at,
      note: 'Cartão em análise: sem resposta imediata da AbacatePay',
    }),
  });
  await b.commit();
}

/** Cupom pelo código (já em maiúsculas). */
export const getCouponSnap = (code: string) => adminDb.collection(COLLECTIONS.coupons).doc(code).get();
