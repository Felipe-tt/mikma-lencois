// Corrida de volta (ret_...) da Uber: o pacote não entregue voltando à loja.
import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { timelineOnOrder } from '@/lib/orders/writeTimeline';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { notifySeller } from '@/lib/push/notifySeller';
import { summarizeOrderItems } from '@/lib/push/summarizeOrderItems';

import { reconcileUberFees } from './uberFees';

type DocRef = FirebaseFirestore.DocumentReference;

const RETURN_NOTE: Record<string, string> = {
  pickup: 'Volta do pacote: entregador indo buscar com o cliente',
  pickup_complete: 'Volta do pacote: entregador pegou o pacote',
  dropoff: 'Volta do pacote: a caminho da loja',
  delivered: 'Pacote de volta na loja (Uber Direct)',
  canceled: 'Volta do pacote cancelada pela Uber',
};

/**
 * Andamento da corrida de volta (ret_...). Grava o status no pedido, uma vez
 * por status, e avisa a equipe quando o pacote chega na loja ou quando a volta
 * é cancelada (aí é preciso falar com a Uber). Devolve true se aplicou.
 */
export async function applyUberReturnStatus(
  orderRef: DocRef,
  returnId: string,
  uberStatus: string,
  trackingUrl?: string,
): Promise<boolean> {
  if (!Object.hasOwn(RETURN_NOTE, uberStatus)) return false;
  const order = await adminDb.runTransaction(async tx => {
    const cur = (await tx.get(orderRef)).data();
    const ret = cur?.delivery?.uberReturn;
    if (!cur || ret?.id !== returnId || ret.status === uberStatus || ret.status === 'delivered') return null;
    const update: Record<string, unknown> = {
      'delivery.uberReturn.status': uberStatus,
      'delivery.uberReturn.updatedAt': new Date().toISOString(),
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineOnOrder(tx, orderRef, {
        status: cur.status,
        at: new Date().toISOString(),
        note: RETURN_NOTE[uberStatus],
      }),
    };
    if (trackingUrl && /^https:\/\//.test(trackingUrl)) {
      update['delivery.uberReturn.trackingUrl'] = trackingUrl.slice(0, 300);
    }
    if (uberStatus === 'delivered') update['delivery.uberReturn.deliveredAt'] = new Date().toISOString();
    tx.update(orderRef, update);
    return cur;
  });
  if (!order) return false;

  if (uberStatus === 'delivered' || uberStatus === 'canceled') {
    const items = summarizeOrderItems((order.items ?? []) as Array<{ productName: string; quantity: number }>);
    const title = uberStatus === 'delivered' ? 'Pacote voltou para a loja 📦' : 'Volta do pacote cancelada ⚠️';
    const body =
      uberStatus === 'delivered'
        ? `${items} chegou de volta. Combine uma nova entrega com o cliente.`
        : `A Uber cancelou a volta de ${items}. Fale com o suporte da Uber para saber onde está o pacote.`;
    await notifySeller({
      title,
      body,
      url: `/painel/pedidos/${orderRef.id}`,
      data: { orderId: orderRef.id, event: `uber_return_${uberStatus}` },
    });
    await notifyInApp({
      type: 'uber_problem',
      message: `${title}: ${body}`,
      orderId: orderRef.id,
      url: `/painel/pedidos/${orderRef.id}`,
    });
  }
  if (uberStatus === 'delivered') await reconcileUberFees(orderRef);
  return true;
}
