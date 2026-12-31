import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { GUEST_EMAIL_LINK_TTL_MS, guestOrderLink } from '@/lib/auth/guestAccess';
import { storeIdentity } from '@/lib/content/legal';
import { CONTACT_EMAIL, type EmailItem } from '@/lib/email/layout';
import {
  buildConfirmed,
  buildDelivered,
  buildPreparing,
  buildReadyForPickup,
  buildShipped,
} from '@/lib/email/orderStatusEmails';
import { sendEmail } from '@/lib/email/send';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { getSettings } from '@/lib/settings/settings';
import type { Order, User } from '@/types';

/** E-mail de cada etapa do pedido. 'ready' é a retirada pronta (a situação segue "separando"). */
export type OrderEmailKind = 'paid' | 'preparing' | 'ready' | 'shipped' | 'delivered';

/** E-mail que não saiu, guardado no pedido até sair. `at`: quando a etapa aconteceu. */
interface EmailPending {
  kind: OrderEmailKind;
  at: string;
}

const RETRY_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

/** E-mail da conta: o do cadastro ou, se faltar, o do login. */
async function recipient(uid: string) {
  const user = (await adminDb.collection('users').doc(uid).get()).data() as
    (User & { displayName?: string }) | undefined;
  const email =
    user?.email ||
    (await adminAuth.getUser(uid).then(
      u => u.email,
      () => undefined,
    ));
  return { user, email, firstName: (user?.name ?? user?.displayName ?? '').split(' ')[0] || 'cliente' };
}

/** Produtos do pedido que saíram do site. Sem resposta do banco, nenhum. */
async function hiddenProducts(order: Order): Promise<string[]> {
  const ids = [...new Set((order.items ?? []).map(i => i.productId).filter(Boolean))];
  if (ids.length === 0) return [];
  try {
    const snaps = await adminDb.getAll(...ids.map(id => adminDb.collection('products').doc(id)));
    return snaps.filter(s => !s.exists || s.get('active') === false).map(s => s.id);
  } catch {
    return [];
  }
}

async function build(order: Order, kind: OrderEmailKind, name: string, link: string | undefined, at: Date) {
  if (kind === 'paid') return buildConfirmed({ ...order, items: order.items as EmailItem[] }, name, at, link);
  if (kind === 'shipped') return buildShipped(order, name, at, link);
  if (kind === 'delivered') return buildDelivered(order, name, link, await hiddenProducts(order));
  const storeAddress = async () => storeIdentity(await getSettings()).address;
  if (kind === 'ready') return buildReadyForPickup(order, name, await storeAddress(), link);
  // Retirada na loja: o e-mail de separação diz onde buscar.
  const carrier =
    order.delivery?.carrier ?? (order as { selectedShipping?: { carrier?: string } }).selectedShipping?.carrier;
  return buildPreparing(order, name, carrier === 'pickup' ? { address: await storeAddress() } : undefined, link);
}

/** Monta e manda. false = a conta não tem e-mail; erro = não saiu. */
async function send(order: Order, kind: OrderEmailKind, at: Date): Promise<boolean> {
  const { user, email, firstName } = await recipient(order.userId);
  if (!email) return false;
  // Convidado: o botão já abre o pedido, sem senha (lib/auth/guestAccess.ts).
  const link = guestOrderLink(order.id, order.userId, user, GUEST_EMAIL_LINK_TTL_MS);
  const payload = await build(order, kind, firstName, link, at);
  await sendEmail({ to: email, ...payload, from: 'noreply', replyTo: CONTACT_EMAIL });
  return true;
}

/**
 * E-mail ao cliente quando o pedido muda de etapa. Nunca lança: a etapa já
 * foi gravada. Se não sair, fica anotado no pedido e `retryOrderEmails` manda
 * depois; antes o cliente ficava sem a confirmação ou o rastreio para sempre.
 */
export async function sendOrderEmail(
  order: Order,
  kind: OrderEmailKind,
): Promise<{ sent: boolean; error: string | null }> {
  const at = new Date();
  try {
    return { sent: await send(order, kind, at), error: null };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error('[order-email] %s não enviado, pedido %s:', kind, order.id, error);
    const emailPending: EmailPending = { kind, at: at.toISOString() };
    await adminDb
      .collection('orders')
      .doc(order.id)
      .update({ emailPending })
      .catch(e => console.error('[order-email] não anotou o reenvio, pedido %s:', order.id, e));
    return { sent: false, error };
  }
}

/** O e-mail ainda faz sentido: o pedido continua na etapa de que ele fala. */
function stillTrue(order: Order, kind: OrderEmailKind): boolean {
  if (kind === 'ready') return order.status === 'preparing' && !!order.delivery?.readyAt;
  if (kind === 'preparing') return order.status === 'preparing' && !order.delivery?.readyAt;
  return order.status === kind;
}

/**
 * De hora em hora: manda o que não saiu. Desiste depois de 3 dias, ou na hora
 * se o endereço do cliente não existe, e avisa a equipe para falar com ele.
 */
export async function retryOrderEmails(now = Date.now()): Promise<{ enviados: number; erros: number }> {
  const snap = await adminDb.collection('orders').where('emailPending.at', '>=', '').limit(50).get();
  const result = { enviados: 0, erros: 0 };
  for (const doc of snap.docs) {
    const order = { id: doc.id, ...doc.data() } as Order & { emailPending: EmailPending };
    const { kind, at } = order.emailPending;
    const done = () => doc.ref.update({ emailPending: FieldValue.delete() });
    try {
      if (stillTrue(order, kind) && (await send(order, kind, new Date(at)))) result.enviados++;
      await done();
    } catch (err) {
      result.erros++;
      const invalid = (err as { code?: string }).code === 'validation_error';
      if (!invalid && now - new Date(at).getTime() < RETRY_WINDOW_MS) continue;
      const short = order.id.slice(-8).toUpperCase();
      await notifyInApp({
        type: 'email_failed',
        message: `O e-mail do pedido ${short} não chegou ao cliente. Avise por mensagem ou pelo WhatsApp.`,
        orderId: order.id,
      });
      await done().catch(() => {});
    }
  }
  return result;
}
