import { FieldValue } from 'firebase-admin/firestore';

import { GUEST_EMAIL_LINK_TTL_MS, guestOrderLink } from '@/lib/auth/guestAccess';
import { customerContact } from '@/lib/email/customerContact';
import { CONTACT_EMAIL, type EmailItem, type EmailMoney } from '@/lib/email/layout';
import {
  buildCancelled,
  buildDuplicateRefunded,
  buildRefunded,
  buildWithdrawalReceived,
} from '@/lib/email/orderStatusEmails';
import { sendEmail, emailEnabled } from '@/lib/email/send';
import { adminDb } from '@/lib/firebase/admin';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { exchangeCredit, owedOnCancel } from '@/lib/returns/refund';

/**
 * Convidado não tem senha: o "Ver pedido" sem o link de acesso caía num
 * login impossível e ele não via o cancelamento nem o estorno.
 */
function accessLink(orderId: string, userId: string, userData: Record<string, unknown>): string | undefined {
  return guestOrderLink(orderId, userId, userData, GUEST_EMAIL_LINK_TTL_MS);
}

type CancelledOrder = {
  userId?: string;
  items?: unknown;
  totalCents?: number;
  troca?: { creditoPagoCents?: number; aguardandoPecas?: boolean } | null;
} & EmailMoney;

interface CancelOpts {
  refund: boolean;
  refunded?: boolean;
  byCustomer?: boolean;
  reason?: string;
  emTransito?: boolean;
}
type RefundedOrder = Pick<CancelledOrder, 'userId' | 'totalCents' | 'troca'> & { payment?: { method?: string } };

/** E-mail de cancelamento ou de estorno que não saiu, guardado no pedido até sair. */
type Kept = { at: string } & (
  { kind: 'cancelled'; opts: CancelOpts } | { kind: 'refunded'; how: RefundHow; cents: number }
);

const RETRY_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

async function keepForLater(orderId: string, kept: Kept): Promise<void> {
  await adminDb
    .collection('orders')
    .doc(orderId)
    // Sem os campos vazios: o banco recusa undefined.
    .update({ closingEmailPending: JSON.parse(JSON.stringify(kept)) })
    .catch(e => console.error('[closing-email] não anotou o reenvio, pedido %s:', orderId, e));
}

/** De hora em hora: manda o que não saiu, por até 3 dias. */
export async function retryClosingEmails(now = Date.now()): Promise<{ enviados: number; erros: number }> {
  const snap = await adminDb.collection('orders').where('closingEmailPending.at', '>=', '').limit(50).get();
  const result = { enviados: 0, erros: 0 };
  for (const doc of snap.docs) {
    const order = doc.data() as CancelledOrder & {
      closingEmailPending: Kept;
      status?: string;
      payment?: { refundStatus?: string };
    };
    const kept = order.closingEmailPending;
    try {
      // O valor guardado: na devolução de uma parte, não é o do pedido inteiro.
      if (kept.kind === 'refunded') await sendRefunded(doc.id, order, kept.how, kept.cents);
      // Pedido que voltou a valer não recebe "foi cancelado".
      else if (order.status === 'cancelled') {
        const refunded = kept.opts.refunded || order.payment?.refundStatus === 'done';
        await sendCancelled(doc.id, order, { ...kept.opts, refunded });
      }
      result.enviados++;
    } catch (err) {
      result.erros++;
      console.error('[closing-email] reenvio falhou, pedido %s:', doc.id, err);
      const invalid = (err as { code?: string }).code === 'validation_error';
      if (!invalid && now - new Date(kept.at).getTime() < RETRY_WINDOW_MS) continue;
      await notifyInApp({
        type: 'email_failed',
        message: `O e-mail do pedido ${doc.id.slice(-8).toUpperCase()} não chegou ao cliente. Avise por mensagem ou pelo WhatsApp.`,
        orderId: doc.id,
      });
    }
    await doc.ref.update({ closingEmailPending: FieldValue.delete() }).catch(() => {});
  }
  return result;
}

/** Itens e valores do pedido no formato dos modelos de e-mail. */
function emailOrder(orderId: string, order: CancelledOrder) {
  return {
    id: orderId,
    items: (order.items ?? []) as EmailItem[],
    totalCents: order.totalCents ?? 0,
    exchangeCreditCents: exchangeCredit(order),
    oldPiecesPending: order.troca?.aguardandoPecas === true,
    productsCents: order.productsCents,
    shippingCents: order.shippingCents,
    pixDiscountCents: order.pixDiscountCents,
    couponDiscountCents: order.couponDiscountCents,
    discountCents: order.discountCents,
    couponCode: order.couponCode,
    payment: order.payment,
  };
}

/**
 * Avisa o cliente que o pedido foi cancelado (pela loja ou por ele mesmo).
 * Antes nenhum dos dois cancelamentos mandava e-mail: quem já tinha pago
 * descobria por acaso, sem saber do reembolso.
 *
 * Best-effort: chamado depois do commit da transação e nunca lança, uma
 * falha de e-mail não pode desfazer nem quebrar o cancelamento.
 */
export async function notifyOrderCancelled(orderId: string, order: CancelledOrder, opts: CancelOpts): Promise<void> {
  if (!emailEnabled()) return;
  try {
    await sendCancelled(orderId, order, opts);
  } catch (err) {
    console.error('[notifyOrderCancelled] falha ao enviar e-mail do pedido %s:', orderId, err);
    await keepForLater(orderId, { kind: 'cancelled', at: new Date().toISOString(), opts });
  }
}

async function sendCancelled(orderId: string, order: CancelledOrder, opts: CancelOpts): Promise<void> {
  if (!order.userId) return;
  const contact = await customerContact(order.userId);
  if (!contact) return;
  const { email, firstName } = contact;
  const payload = buildCancelled(
    emailOrder(orderId, order),
    firstName,
    opts,
    accessLink(orderId, order.userId, contact.userData),
  );
  await sendEmail({
    to: email,
    subject: payload.subject,
    text: payload.text,
    html: payload.html,
    from: 'noreply',
    replyTo: CONTACT_EMAIL,
  });
}

/** Por onde o dinheiro voltou: estorno do pagamento, PIX na chave CPF ou direto pela loja. */
export type RefundHow = 'estorno' | 'cpf' | 'fora';

/**
 * Avisa o cliente que o estorno foi concluído (pelo painel, por fora ou
 * direto na AbacatePay). Antes ele só recebia "será devolvido" no
 * cancelamento e nunca sabia quando o dinheiro voltou. Best-effort.
 */
export async function notifyOrderRefunded(orderId: string, order: RefundedOrder, how: RefundHow): Promise<void> {
  if (!emailEnabled()) return;
  try {
    await sendRefunded(orderId, order, how);
  } catch (err) {
    console.error('[notifyOrderRefunded] falha ao enviar e-mail do pedido %s:', orderId, err);
    await keepForLater(orderId, { kind: 'refunded', at: new Date().toISOString(), how, cents: owedOnCancel(order) });
  }
}

async function sendRefunded(
  orderId: string,
  order: RefundedOrder,
  how: RefundHow,
  cents = owedOnCancel(order),
): Promise<void> {
  if (!order.userId) return;
  const contact = await customerContact(order.userId);
  if (!contact) return;
  const { email, firstName } = contact;
  let method: 'pix' | 'card' | 'cpf' | 'outro' = order.payment?.method === 'card' ? 'card' : 'pix';
  if (how === 'cpf') method = 'cpf';
  else if (how === 'fora') method = 'outro';
  const payload = buildRefunded(
    { id: orderId, totalCents: cents },
    firstName,
    method,
    accessLink(orderId, order.userId, contact.userData),
  );
  await sendEmail({
    to: email,
    subject: payload.subject,
    text: payload.text,
    html: payload.html,
    from: 'noreply',
    replyTo: CONTACT_EMAIL,
  });
}

/**
 * Cobrança paga em dobro devolvida (o pedido segue pago). Best-effort: nunca lança.
 */
export async function notifyDuplicateRefunded(
  orderId: string,
  order: { userId?: string; payment?: { duplicateCents?: Record<string, number> } },
  chargeId: string,
): Promise<void> {
  if (!emailEnabled() || !order.userId) return;
  try {
    const contact = await customerContact(order.userId);
    if (!contact) return;
    // Cartão no site é card_, pela página da AbacatePay é bill_; o resto é PIX.
    const method = chargeId.startsWith('card_') || chargeId.startsWith('bill_') ? 'card' : 'pix';
    const payload = buildDuplicateRefunded(
      { id: orderId },
      contact.firstName,
      method,
      order.payment?.duplicateCents?.[chargeId],
      accessLink(orderId, order.userId, contact.userData),
    );
    await sendEmail({
      to: contact.email,
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
      from: 'noreply',
      replyTo: CONTACT_EMAIL,
    });
  } catch (err) {
    console.error('[notifyDuplicateRefunded] falha ao enviar e-mail do pedido %s (ignorado):', orderId, err);
  }
}

/**
 * Confirma ao cliente, na hora, que o pedido de desistência chegou (Decreto
 * 7.962/2013, art. 5º, § 4º). Best-effort: nunca lança.
 */
export async function notifyWithdrawalReceived(
  orderId: string,
  order: CancelledOrder,
  opts: { at: Date; emTransito?: boolean },
): Promise<void> {
  if (!emailEnabled() || !order.userId) return;
  try {
    const contact = await customerContact(order.userId);
    if (!contact) return;
    const { email, firstName } = contact;
    const payload = buildWithdrawalReceived(
      emailOrder(orderId, order),
      firstName,
      opts,
      accessLink(orderId, order.userId, contact.userData),
    );
    await sendEmail({
      to: email,
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
      from: 'noreply',
      replyTo: CONTACT_EMAIL,
    });
  } catch (err) {
    console.error('[notifyWithdrawalReceived] falha ao enviar e-mail do pedido %s (ignorado):', orderId, err);
  }
}
