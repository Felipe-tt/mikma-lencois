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
export async function notifyOrderCancelled(
  orderId: string,
  order: CancelledOrder,
  opts: { refund: boolean; refunded?: boolean; byCustomer?: boolean; reason?: string; emTransito?: boolean },
): Promise<void> {
  if (!emailEnabled() || !order.userId) return;
  try {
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
  } catch (err) {
    console.error('[notifyOrderCancelled] falha ao enviar e-mail do pedido %s (ignorado):', orderId, err);
  }
}

/** Por onde o dinheiro voltou: estorno do pagamento, PIX na chave CPF ou direto pela loja. */
export type RefundHow = 'estorno' | 'cpf' | 'fora';

/**
 * Avisa o cliente que o estorno foi concluído (pelo painel, por fora ou
 * direto na AbacatePay). Antes ele só recebia "será devolvido" no
 * cancelamento e nunca sabia quando o dinheiro voltou. Best-effort.
 */
export async function notifyOrderRefunded(
  orderId: string,
  order: { userId?: string; totalCents?: number; payment?: { method?: string }; troca?: CancelledOrder['troca'] },
  how: RefundHow,
): Promise<void> {
  if (!emailEnabled() || !order.userId) return;
  try {
    const contact = await customerContact(order.userId);
    if (!contact) return;
    const { email, firstName } = contact;
    let method: 'pix' | 'card' | 'cpf' | 'outro' = order.payment?.method === 'card' ? 'card' : 'pix';
    if (how === 'cpf') method = 'cpf';
    else if (how === 'fora') method = 'outro';
    const payload = buildRefunded(
      { id: orderId, totalCents: owedOnCancel(order) },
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
  } catch (err) {
    console.error('[notifyOrderRefunded] falha ao enviar e-mail do pedido %s (ignorado):', orderId, err);
  }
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
