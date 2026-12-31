import { FieldValue } from 'firebase-admin/firestore';

import { GUEST_EMAIL_LINK_TTL_MS, guestOrderLink } from '@/lib/auth/guestAccess';
import { storeIdentity } from '@/lib/content/legal';
import { CONTACT_EMAIL } from '@/lib/email/layout';
import { buildReadyForPickup } from '@/lib/email/orderStatusEmails';
import { sendEmail } from '@/lib/email/send';
import { adminDb } from '@/lib/firebase/admin';
import { StatusError } from '@/lib/orders/advanceStatus';
import { isPickup } from '@/lib/orders/pickupSteps';
import { shippingBlockReason } from '@/lib/orders/shippingBlock';
import { timelineOnOrder } from '@/lib/orders/writeTimeline';
import { getSettings } from '@/lib/settings/settings';
import type { Order, User } from '@/types';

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

  try {
    const user = (await adminDb.collection('users').doc(order.userId).get()).data() as User | undefined;
    if (!user?.email) return { emailed: false };
    const payload = buildReadyForPickup(
      order,
      (user.name ?? '').split(' ')[0] || 'cliente',
      storeIdentity(await getSettings()).address,
      guestOrderLink(order.id, order.userId, user, GUEST_EMAIL_LINK_TTL_MS),
    );
    await sendEmail({ to: user.email, ...payload, from: 'noreply', replyTo: CONTACT_EMAIL });
    return { emailed: true };
  } catch (err) {
    console.error('[pickup-ready] e-mail não enviado:', err instanceof Error ? err.message : err);
    return { emailed: false };
  }
}
