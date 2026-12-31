import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { costsRef } from '@/lib/orders/internalCosts';
import { orderDoc } from '@/lib/orders/repository.server';
import { shippingBlockReason } from '@/lib/orders/shippingBlock';
import { timelineOnOrder } from '@/lib/orders/writeTimeline';
import { COLLECTIONS } from '@/lib/platform/collections';
import { clearUberRide } from '@/lib/shipping/uberRideReset';

/** Custos internos do pedido (orders/{id}/interno/custos). */
export const getOrderInternalCostsSnap = (orderId: string) => costsRef(orderDoc(orderId)).get();

/**
 * Retirada na loja: o pedido vai direto para 'delivered'. Relê na transação
 * o status e as travas de envio. Devolve true, 'despachado' (não está mais
 * esperando envio) ou o motivo da trava.
 */
export function markPickedUp(orderId: string, nfeProduction: boolean): Promise<true | 'despachado' | string> {
  const orderRef = orderDoc(orderId);
  return adminDb.runTransaction(async (tx): Promise<true | 'despachado' | string> => {
    const fresh = await tx.get(orderRef);
    const current = fresh.data();
    if (!current || !['paid', 'preparing'].includes(current.status)) return 'despachado';
    const blockReason = shippingBlockReason(current, { nfeProducao: nfeProduction });
    if (blockReason) return blockReason;
    const at = new Date().toISOString();
    tx.update(orderRef, {
      status: 'delivered',
      'delivery.carrier': 'pickup',
      'delivery.trackingCode': null,
      'delivery.dispatchedAt': FieldValue.serverTimestamp(),
      'delivery.deliveredAt': FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      timeline: FieldValue.arrayUnion({ status: 'delivered', at, note: 'Cliente retirou na loja' }),
    });
    return true;
  });
}

/**
 * Trava o despacho pela Uber antes de chamar a Uber. Devolve a tentativa
 * (chave da corrida) ou 0 se o pedido não está esperando envio ou já está
 * sendo despachado. A tentativa só avança quando a corrida anterior é
 * cancelada ou recusada; um despacho que caiu sem resposta repete a chave.
 */
export function lockUberDispatch(orderId: string, lockMs: number): Promise<number> {
  const orderRef = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const fresh = await tx.get(orderRef);
    const data = fresh.data() ?? {};
    if (!['paid', 'preparing'].includes(data.status)) return 0;
    const d = (data.delivery ?? {}) as { dispatchLockAt?: number; uberAttempts?: number };
    if (Date.now() - (d.dispatchLockAt ?? 0) < lockMs) return 0;
    const attempt = d.uberAttempts ?? 1;
    tx.update(orderRef, { 'delivery.dispatchLockAt': Date.now(), 'delivery.uberAttempts': attempt });
    return attempt;
  });
}

/** Solta a trava do despacho; `advanceAttempt` passa para a próxima chave. */
export async function releaseUberDispatchLock(orderId: string, advanceAttempt: boolean) {
  await orderDoc(orderId).update({
    'delivery.dispatchLockAt': FieldValue.delete(),
    ...(advanceAttempt ? { 'delivery.uberAttempts': FieldValue.increment(1) } : {}),
  });
}

/**
 * O pedido ainda pode sair (paid ou preparing)? Se não, solta a trava do
 * despacho na mesma transação.
 */
export function stillDispatchable(orderId: string): Promise<boolean> {
  const ref = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const fresh = await tx.get(ref);
    if (['paid', 'preparing'].includes(fresh.data()?.status)) return true;
    tx.update(ref, { 'delivery.dispatchLockAt': FieldValue.delete() });
    return false;
  });
}

/** Pedido despachado pela Uber: pedido e custo juntos, num batch. */
export async function saveUberShipped(params: {
  orderId: string;
  feeCents: number;
  deliveryId: string;
  sandbox: boolean;
  trackingUrl: unknown;
  pinRequired: boolean;
  pin: string | null;
  note: string;
}) {
  const ref = orderDoc(params.orderId);
  const shippedBatch = adminDb.batch();
  shippedBatch.set(costsRef(ref), { shippingCostCents: params.feeCents }, { merge: true });
  shippedBatch.update(ref, {
    status: 'shipped',
    'delivery.carrier': 'uber_direct',
    'delivery.uberDirectDeliveryId': params.deliveryId,
    'delivery.uberSandbox': params.sandbox,
    'delivery.trackingUrl': params.trackingUrl,
    'delivery.trackingCode': null,
    'delivery.dispatchedAt': FieldValue.serverTimestamp(),
    'delivery.dispatchLockAt': FieldValue.delete(),
    // Código que o cliente fala para o entregador (null quando a corrida
    // não pede; se a Uber não devolveu ainda, a sincronização preenche).
    'delivery.pinRequired': params.pinRequired,
    'delivery.pin': params.pin,
    updatedAt: FieldValue.serverTimestamp(),
    // Custo e status da Uber ficam só no histórico da equipe.
    ...timelineOnOrder(shippedBatch, ref, {
      status: 'shipped',
      at: new Date().toISOString(),
      note: params.note,
    }),
  });
  await shippedBatch.commit();
}

/**
 * Entrega cancelada: o pedido volta para a fila de despacho, relendo na
 * transação (a Uber pode ter marcado "entregue" enquanto a corrida era
 * cancelada). Devolve false se o pedido mudou.
 */
export function returnOrderToDispatchQueue(params: {
  orderId: string;
  uberDirectDeliveryId: string | undefined;
  selectedCarrier: string | null;
  note: string;
  /** Etiqueta dos Correios já postada: não serve para o próximo envio. */
  dropLabel?: boolean;
}): Promise<boolean> {
  const { uberDirectDeliveryId } = params;
  const cancelRef = orderDoc(params.orderId);
  return adminDb.runTransaction(async tx => {
    const current = (await tx.get(cancelRef)).data();
    const cancelEvent = {
      status: 'delivery_cancelled',
      at: new Date().toISOString(),
      note: params.note,
    };
    // O aviso de cancelamento da Uber chegou primeiro e já devolveu o
    // pedido para a fila: só registra quem cancelou.
    if (uberDirectDeliveryId && current?.status === 'preparing' && !current.delivery?.uberDirectDeliveryId) {
      tx.update(cancelRef, {
        updatedAt: FieldValue.serverTimestamp(),
        ...timelineOnOrder(tx, cancelRef, cancelEvent),
      });
      return true;
    }
    if (current?.status !== 'shipped') return false;
    // Mesma corrida ainda no pedido: o webhook do cancelamento não chegou
    // antes e a chave do próximo despacho ainda não avançou.
    const sameRide = !!uberDirectDeliveryId && current.delivery?.uberDirectDeliveryId === uberDirectDeliveryId;
    tx.update(cancelRef, {
      status: 'preparing',
      // Volta pra transportadora que o cliente escolheu. Antes ficava null e
      // o novo despacho saía sem nome de transportadora nem link de rastreio
      // (e-mail, página do pedido) e fora do caixa de frete.
      'delivery.carrier': params.selectedCarrier,
      'delivery.trackingCode': null,
      'delivery.melhorEnvioOrderId': null,
      'delivery.uberDirectDeliveryId': null,
      // Próximo despacho pela Uber usa uma chave nova (a mesma devolveria a corrida cancelada).
      ...(sameRide ? { 'delivery.uberAttempts': FieldValue.increment(1) } : {}),
      'delivery.labelUrl': null,
      // Sem isto o rastreio do objeto velho devolvia o pedido a "Enviado".
      ...(params.dropLabel ? { 'delivery.prePostagem': FieldValue.delete() } : {}),
      // Entregador, mapa, código e último status da corrida cancelada: se
      // ficassem, o "a caminho da loja" da próxima corrida era descartado
      // como repetido e o mapa mostrava o motoboy antigo.
      ...clearUberRide(),
      updatedAt: FieldValue.serverTimestamp(),
      // Quem cancelou e o motivo ficam só no histórico da equipe.
      ...timelineOnOrder(tx, cancelRef, cancelEvent),
    });
    return true;
  });
}

/** Pedido da corrida da Uber (entrega). */
export const findOrderByUberDelivery = (deliveryId: string) =>
  adminDb.collection(COLLECTIONS.orders).where('delivery.uberDirectDeliveryId', '==', deliveryId).limit(1).get();

/** Pedido da corrida de volta da Uber (ret_...). */
export const findOrderByUberReturn = (deliveryId: string) =>
  adminDb.collection(COLLECTIONS.orders).where('delivery.uberReturn.id', '==', deliveryId).limit(1).get();

const trackingCacheDoc = (code: string) => adminDb.collection(COLLECTIONS.trackingCache).doc(code);

export const getTrackingCacheSnap = (code: string) => trackingCacheDoc(code).get();

/** Guarda o rastreio; expireAt é só para o TTL do Firestore. */
export async function saveTrackingCache(code: string, data: Record<string, unknown>) {
  await trackingCacheDoc(code).set(data);
}
