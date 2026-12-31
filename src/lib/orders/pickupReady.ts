import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { StatusError } from '@/lib/orders/advanceStatus';
import { sendOrderEmail } from '@/lib/orders/orderEmail.server';
import { isPickup } from '@/lib/orders/pickupSteps';
import { shippingBlockReason } from '@/lib/orders/shippingBlock';
import { timelineOnOrder } from '@/lib/orders/writeTimeline';
import type { Order } from '@/types';

/**
 * Retirada na loja: marca o pedido separado como pronto e avisa o cliente.
 * A situação continua "separando" (só muda quando ele busca). Um aviso por
 * pedido: dois toques seguidos não mandam dois e-mails.
 */
export async function markReadyForPickup(orderId: string): Promise<{ emailed: boolean }> {
  const ref = adminDb.collection('orders').doc(orderId);
  const now = new Date().toISOString();
  const order = await adminDb.runTransaction(async (tx): Promise<Order> => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new StatusError(404, 'Pedido não encontrado');
    const current = { id: snap.id, ...snap.data() } as Order;
    if (!isPickup(current)) throw new StatusError(400, 'Este pedido não é de retirada na loja.');
    if (current.status !== 'preparing' || current.delivery?.readyAt) {
      throw new StatusError(409, 'Este pedido já foi atualizado. Atualize a página.');
    }
    const blocked = shippingBlockReason(current);
    if (blocked) throw new StatusError(409, blocked);
    tx.update(ref, {
      'delivery.readyAt': now,
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineOnOrder(tx, ref, { status: 'ready_for_pickup', at: now }),
    });
    return current;
  });

  // O cliente lê a data de "pronto" no pedido; o e-mail que falhar sai depois.
  const ready = { ...order, delivery: { ...order.delivery, readyAt: now } } as Order;
  return { emailed: (await sendOrderEmail(ready, 'ready')).sent };
}
