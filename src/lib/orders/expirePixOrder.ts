import { FieldValue } from 'firebase-admin/firestore';

import { GUEST_EMAIL_LINK_TTL_MS, guestOrderLink } from '@/lib/auth/guestAccess';
import { customerContact } from '@/lib/email/customerContact';
import { CONTACT_EMAIL } from '@/lib/email/layout';
import { buildPixExpired } from '@/lib/email/orderStatusEmails';
import { sendEmail } from '@/lib/email/send';
import { adminDb } from '@/lib/firebase/admin';
import { revalidateOrderStock } from '@/lib/inventory/revalidateStock';
import { prepareReservationRelease } from '@/lib/orders/releaseReservation';
import { cancelReplaced, paidReplacement } from '@/lib/orders/replacedOrder';
import { timelineOnOrder } from '@/lib/orders/writeTimeline';

/**
 * PIX venceu sem pagamento: pedido vai para payment_expired e a reserva de
 * estoque é liberada, na MESMA transação que confere o status (um pagamento
 * confirmado ao mesmo tempo não pode ser marcado como expirado). Depois avisa
 * o cliente por e-mail, com o link para gerar um PIX novo.
 *
 * Usado pelo webhook (evento legado), pela checagem de status do pedido e
 * pelo cron. `txId`, quando vem, precisa ser o PIX atual do pedido: um PIX
 * antigo vencendo depois de o cliente gerar outro não expira o novo.
 *
 * Devolve true se expirou agora (false se já não estava pendente).
 */
export async function expirePixOrder(orderId: string, txId: string | undefined, note: string): Promise<boolean> {
  const orderRef = adminDb.collection('orders').doc(orderId);
  const order = await adminDb.runTransaction(async tx => {
    const snap = await tx.get(orderRef);
    if (!snap.exists) return null;
    const data = snap.data()!;
    if (data.status !== 'pending_payment') return null;
    if (txId && data.payment?.txId && txId !== data.payment.txId) return null;

    const release = await prepareReservationRelease(tx, data.items);

    tx.update(orderRef, {
      status: 'payment_expired',
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineOnOrder(tx, orderRef, { status: 'payment_expired', at: new Date().toISOString(), note }),
    });
    release();
    return data;
  });
  if (!order) return false;
  revalidateOrderStock(order.items);

  // O cliente já refez a compra e pagou o pedido novo: este sai sem o
  // "PIX expirou" (lib/orders/replacedOrder.ts).
  const replacedBy = await paidReplacement(order).catch(() => null);
  if (replacedBy) {
    await cancelReplaced(orderId, replacedBy).catch(err =>
      console.warn('[expirePixOrder] pedido refeito %s:', orderId, err),
    );
    return true;
  }

  try {
    const contact = await customerContact(order.userId as string);
    if (contact) {
      const payload = buildPixExpired(
        { id: orderId, totalCents: order.totalCents as number, troca: order.troca },
        contact.firstName,
        guestOrderLink(orderId, order.userId as string, contact.userData, GUEST_EMAIL_LINK_TTL_MS),
      );
      await sendEmail({
        to: contact.email,
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
        from: 'noreply',
        replyTo: CONTACT_EMAIL,
      });
    }
  } catch (err) {
    console.error('[expirePixOrder] e-mail de PIX expirado falhou (ignorado):', err);
  }
  return true;
}
