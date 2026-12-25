import { timingSafeEqual } from 'crypto';

import { BASE_URL, CONTACT_EMAIL } from '@/lib/email/layout';
import { adminDb } from '@/lib/firebase/admin';
import { emailOptOutMac } from '@/lib/platform/piiCrypto';

/**
 * Descadastro dos e-mails que não são essenciais (lembrete de avaliação,
 * "avise-me quando chegar"). E-mail de pedido, pagamento, senha e segurança
 * não passa por aqui e sai sempre.
 *
 * A lista (`emailOptOuts`) guarda só um HMAC do e-mail, nunca o endereço. O
 * link leva esse id e uma assinatura dele: ninguém descadastra um e-mail
 * alheio sem ter recebido a mensagem, e o link não expõe o endereço.
 */

const EMAIL_OPT_OUTS = 'emailOptOuts';
export const UNSUBSCRIBE_PATH = '/api/email/descadastrar';

const normalize = (email: string) => email.trim().toLowerCase();

export function optOutId(email: string): string {
  return emailOptOutMac('id', normalize(email));
}

export function unsubscribeToken(email: string): string {
  const id = optOutId(email);
  return `${id}.${emailOptOutMac('link', id)}`;
}

/** Id da lista se o token é válido; null se foi adulterado. */
export function readUnsubscribeToken(token: string): string | null {
  const [id, mac, extra] = String(token ?? '').split('.');
  if (!id || !mac || extra !== undefined || !/^[\w-]{43}$/.test(id)) return null;
  const expected = Buffer.from(emailOptOutMac('link', id));
  const got = Buffer.from(mac);
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
  return id;
}

export function unsubscribeUrl(email: string): string {
  return `${BASE_URL}${UNSUBSCRIBE_PATH}?t=${encodeURIComponent(unsubscribeToken(email))}`;
}

/**
 * Cabeçalhos do descadastro em um clique (RFC 8058): o Gmail e o Outlook
 * mostram "Cancelar inscrição" e fazem o POST direto. O mailto fica de
 * reserva para quem não faz o POST.
 */
export function unsubscribeHeaders(email: string): Record<string, string> {
  return {
    'List-Unsubscribe': `<${unsubscribeUrl(email)}>, <mailto:${CONTACT_EMAIL}?subject=Descadastrar>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

export async function isOptedOut(email: string): Promise<boolean> {
  return (await optedOutAt(email)) !== null;
}

/** Quando o e-mail saiu da lista (ISO), ou null se não saiu. */
export async function optedOutAt(email: string): Promise<string | null> {
  const snap = await adminDb.collection(EMAIL_OPT_OUTS).doc(optOutId(email)).get();
  if (!snap.exists) return null;
  return String((snap.data() as { createdAt?: string } | undefined)?.createdAt ?? '');
}

export async function optOut(id: string, now = new Date()): Promise<void> {
  // Data de agora mesmo se já estava na lista: um avise-me pedido entre um
  // descadastro e outro não sai (ver restockRequests.ts).
  await adminDb.collection(EMAIL_OPT_OUTS).doc(id).set({ createdAt: now.toISOString() }, { merge: true });
}
