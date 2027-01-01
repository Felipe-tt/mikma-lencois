import { escapeHtml } from '@/lib/shared/html';
import { formatCurrency, TIME_ZONE } from '@/lib/utils/format';
import type { Order } from '@/types';

import {
  emailCallout,
  emailCta,
  emailItemsTable,
  emailLayout,
  emailParagraph,
  emailSection,
  emailSignature,
  orderSubject,
  shortOrderId,
  STORE_NAME,
  type EmailItem,
  type EmailMoney,
} from './layout';
import { type EmailPayload, orderUrl } from './orderEmailBase';

/** Pedido cancelado com o pacote já a caminho. */
const IN_TRANSIT =
  'O pacote já tinha saído para entrega. Se ele chegar, recuse o recebimento; se já tiver recebido, responda este e-mail que combinamos a devolução, sem custo para você.';

type RefundEmailOrder = {
  id: string;
  items: EmailItem[];
  totalCents: number;
  /** Peça nova de uma troca: o que foi pago por ela no pedido anterior. */
  exchangeCreditCents?: number;
  /** As peças antigas da troca ainda não voltaram para a loja. */
  oldPiecesPending?: boolean;
} & EmailMoney;

/** O estorno do pedido da peça nova não inclui o que foi pago no pedido anterior. */
function creditLine(order: RefundEmailOrder): string {
  const credit = order.exchangeCreditCents ?? 0;
  if (credit <= 0) return '';
  // Com as peças antigas ainda na casa do cliente, esse valor não volta sozinho.
  if (order.oldPiecesPending) {
    return `Os ${formatCurrency(credit)} do pedido anterior só voltam para você se as peças antigas voltarem para a loja.`;
  }
  return `Os ${formatCurrency(credit)} que você pagou pela peça no pedido anterior também são seus: a loja combina com você se voltam por PIX ou viram outra peça.`;
}

/** Pedido cancelado (pela loja ou pelo cliente). */
export function buildCancelled(
  order: RefundEmailOrder,
  name: string,
  {
    refund,
    refunded = false,
    byCustomer = false,
    reason,
    emTransito = false,
  }: { refund: boolean; refunded?: boolean; byCustomer?: boolean; reason?: string; emTransito?: boolean },
  /** Convidado: link que já abre o pedido (lib/auth/guestAccess.ts). */
  link?: string,
): EmailPayload {
  const id = shortOrderId(order.id);
  const url = link ?? orderUrl(order);
  const total = formatCurrency(order.totalCents);
  const intro = byCustomer
    ? `Olá, <strong>${escapeHtml(name)}</strong>. Confirmamos o cancelamento do seu pedido #${id}, como você pediu.`
    : `Olá, <strong>${escapeHtml(name)}</strong>. Seu pedido #${id} foi cancelado.`;
  const credit = refund ? creditLine(order) : '';
  let moneyText = 'Nenhuma cobrança foi feita.';
  if (refund) {
    // Troca sem diferença a pagar: este pedido não cobrou nada.
    const charged = order.totalCents > 0 || !credit;
    const charge = refunded
      ? `O valor de ${total} já foi devolvido.`
      : `O valor de ${total} será devolvido pelo mesmo meio de pagamento.`;
    moneyText = [charged ? charge : '', credit].filter(Boolean).join(' ');
  }
  const money = moneyText.replace(total, `<strong>${total}</strong>`);
  const html = emailLayout(
    `
    ${emailSection({
      eyebrow: `Pedido #${id}`,
      title: 'Pedido cancelado',
      html: `
        ${emailParagraph(intro)}
        ${reason ? emailParagraph(`Motivo: ${escapeHtml(reason)}`, { muted: true }) : ''}
        ${emailCallout(`<p style="margin:0;font-size:14px;color:#2C1F14;line-height:1.6;">${money}</p>`)}
        ${emTransito ? emailParagraph(IN_TRANSIT) : ''}
        ${emailParagraph('Se tiver qualquer dúvida, é só responder este e-mail.', { muted: true })}
        ${emailItemsTable(order)}
        ${emailCta('Ver pedido', url)}`,
    })}
    ${emailSignature()}`,
    {
      preheader: `Pedido cancelado. ${moneyText}`,
    },
  );
  return {
    subject: orderSubject(id, 'cancelado'),
    html,
    text: [
      byCustomer
        ? `Olá, ${name}. Confirmamos o cancelamento do seu pedido #${id}.`
        : `Olá, ${name}. Seu pedido #${id} foi cancelado.`,
      ...(reason ? [`Motivo: ${reason}`] : []),
      moneyText,
      ...(emTransito ? [IN_TRANSIT] : []),
      '',
      'Dúvidas? Responda este e-mail.',
      `Pedido: ${url}`,
    ].join('\n'),
  };
}

/**
 * Confirmação imediata do pedido de desistência feito no site (Decreto
 * 7.962/2013, art. 5º, § 4º). O cancelamento e o estorno vêm depois, pela
 * equipe, com o e-mail de pedido cancelado.
 */
export function buildWithdrawalReceived(
  order: RefundEmailOrder,
  name: string,
  { at, emTransito = false }: { at: Date; emTransito?: boolean },
  link?: string,
): EmailPayload {
  const id = shortOrderId(order.id);
  const url = link ?? orderUrl(order);
  const total = formatCurrency(order.totalCents);
  const when = at.toLocaleString('pt-BR', {
    timeZone: TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const credit = creditLine(order);
  const charged = order.totalCents > 0 || !credit;
  const refundLine = charged
    ? `Vamos cancelar o pedido e devolver todo o valor pago${credit ? ' nele' : ''}, ${total}, frete incluso, pelo mesmo meio de pagamento.${credit ? ` ${credit}` : ''}`
    : `Vamos cancelar o pedido. ${credit}`;
  const shippedLine =
    'O pedido já saiu para entrega: se ele chegar, você pode recusar o recebimento ou devolver depois, sem custo.';
  const html = emailLayout(
    `
    ${emailSection({
      eyebrow: `Pedido #${id}`,
      title: 'Recebemos seu pedido de desistência',
      html: `
        ${emailParagraph(`Olá, <strong>${escapeHtml(name)}</strong>. Recebemos em ${when} o seu pedido para desistir da compra #${id}.`)}
        ${emailCallout(`<p style="margin:0;font-size:14px;color:#2C1F14;line-height:1.6;">${refundLine.replace(total, `<strong>${total}</strong>`)}</p>`)}
        ${emTransito ? emailParagraph(shippedLine) : ''}
        ${emailParagraph('Você recebe outro e-mail quando o cancelamento for feito. Dúvidas? É só responder este e-mail.', { muted: true })}
        ${emailItemsTable(order)}
        ${emailCta('Ver pedido', url)}`,
    })}
    ${emailSignature()}`,
    { preheader: charged ? `Vamos cancelar o pedido e devolver ${total}.` : refundLine },
  );
  return {
    subject: orderSubject(id, 'com desistência recebida'),
    html,
    text: [
      `Olá, ${name}. Recebemos em ${when} o seu pedido para desistir da compra #${id}.`,
      refundLine,
      ...(emTransito ? [shippedLine] : []),
      '',
      'Você recebe outro e-mail quando o cancelamento for feito.',
      `Pedido: ${url}`,
    ].join('\n'),
  };
}

/** Aviso do cron: pedido sem pagamento há 24h, cancelado em mais 24h. */
export function buildPaymentReminder(
  order: { id: string; items: EmailItem[]; totalCents: number } & EmailMoney,
  name: string,
  link?: string,
): EmailPayload {
  const id = shortOrderId(order.id);
  const url = link ?? orderUrl(order);
  const total = formatCurrency(order.totalCents);
  const html = emailLayout(
    `
    ${emailSection({
      eyebrow: `Pedido #${id}`,
      title: 'Seu pedido ainda espera o pagamento',
      html: `
        ${emailParagraph(`Olá, <strong>${escapeHtml(name)}</strong>. Seu pedido #${id} (${total}) ainda não foi pago.`)}
        ${emailCallout(`<p style="margin:0;font-size:14px;color:#2C1F14;line-height:1.6;">Se o pagamento não for feito em <strong>24 horas</strong>, o pedido é cancelado e os itens voltam para a loja.</p>`)}
        ${emailItemsTable(order)}
        ${emailCta('Pagar agora', url)}`,
    })}
    ${emailSignature()}`,
    { preheader: `Seu pedido de ${total} ainda espera o pagamento. Faltam 24 horas.` },
  );
  return {
    subject: orderSubject(id, 'aguardando pagamento'),
    html,
    text: [
      `Olá, ${name}. Seu pedido #${id} (${total}) ainda não foi pago.`,
      'Se o pagamento não for feito em 24 horas, o pedido é cancelado e os itens voltam para a loja.',
      '',
      `Pagar agora: ${url}`,
    ].join('\n'),
  };
}

/** Estorno concluído: o dinheiro voltou (ou foi devolvido por fora pela loja). */
export function buildRefunded(
  order: Pick<Order, 'id' | 'totalCents'>,
  name: string,
  method: 'card' | 'pix' | 'cpf' | 'outro',
  link?: string,
): EmailPayload {
  const id = shortOrderId(order.id);
  const url = link ?? orderUrl(order);
  const total = formatCurrency(order.totalCents);
  let when = 'A loja devolveu o valor direto para você.';
  if (method === 'card') when = 'No cartão, o valor aparece em até duas faturas, conforme o banco.';
  else if (method === 'pix') when = 'No PIX, o valor volta para a conta que fez o pagamento.';
  // Só parte do pedido: não é estorno do cartão, então não vem na fatura.
  else if (method === 'cpf') when = 'O valor foi enviado por PIX para a chave CPF de quem comprou.';
  const html = emailLayout(
    `
    ${emailSection({
      eyebrow: `Pedido #${id}`,
      title: 'Estorno feito',
      html: `
        ${emailParagraph(`Olá, <strong>${escapeHtml(name)}</strong>. Devolvemos <strong>${total}</strong> do pedido #${id}.`)}
        ${emailCallout(`<p style="margin:0;font-size:14px;color:#2C1F14;line-height:1.6;">${when}</p>`)}
        ${emailParagraph('Se tiver qualquer dúvida, é só responder este e-mail.', { muted: true })}
        ${emailCta('Ver pedido', url)}`,
    })}
    ${emailSignature()}`,
    { preheader: `Devolvemos ${total} do pedido #${id}.` },
  );
  return {
    subject: orderSubject(id, 'estornado'),
    html,
    text: [
      `Olá, ${name}. Devolvemos ${total} do pedido #${id}.`,
      when,
      '',
      'Dúvidas? Responda este e-mail.',
      `Pedido: ${url}`,
    ].join('\n'),
  };
}

/**
 * O cliente pagou o mesmo pedido duas vezes e a loja devolveu a cobrança a
 * mais. O pedido continua pago e segue normal.
 */
export function buildDuplicateRefunded(
  order: Pick<Order, 'id'>,
  name: string,
  method: 'card' | 'pix',
  amountCents?: number,
  link?: string,
): EmailPayload {
  const id = shortOrderId(order.id);
  const url = link ?? orderUrl(order);
  const amount = typeof amountCents === 'number' && amountCents > 0 ? formatCurrency(amountCents) : null;
  const what = amount ? `os <strong>${amount}</strong> pagos a mais` : 'o pagamento feito a mais';
  const whatText = amount ? `os ${amount} pagos a mais` : 'o pagamento feito a mais';
  const when =
    method === 'card'
      ? 'No cartão, o valor aparece em até duas faturas, conforme o banco.'
      : 'No PIX, o valor volta para a conta que fez o pagamento.';
  const html = emailLayout(
    `
    ${emailSection({
      eyebrow: `Pedido #${id}`,
      title: 'Devolvemos o pagamento duplicado',
      html: `
        ${emailParagraph(`Olá, <strong>${escapeHtml(name)}</strong>. O pedido #${id} foi pago duas vezes, e já devolvemos ${what}.`)}
        ${emailCallout(`<p style="margin:0;font-size:14px;color:#2C1F14;line-height:1.6;">${when} Seu pedido continua confirmado e segue normalmente.</p>`)}
        ${emailParagraph('Se tiver qualquer dúvida, é só responder este e-mail.', { muted: true })}
        ${emailCta('Ver pedido', url)}`,
    })}
    ${emailSignature()}`,
    { preheader: `Devolvemos ${amount ?? 'o pagamento'} pago a mais no pedido #${id}.` },
  );
  return {
    subject: orderSubject(id, 'com pagamento duplicado devolvido'),
    html,
    text: [
      `Olá, ${name}. O pedido #${id} foi pago duas vezes, e já devolvemos ${whatText}.`,
      when,
      'Seu pedido continua confirmado e segue normalmente.',
      '',
      'Dúvidas? Responda este e-mail.',
      `Pedido: ${url}`,
    ].join('\n'),
  };
}

/**
 * Link de acesso ao pedido de quem comprou sem cadastro (lib/auth/guestAccess.ts):
 * abre o pedido em qualquer aparelho, sem senha. Vale 24 horas.
 */
export function buildGuestAccess(orderId: string, url: string): EmailPayload {
  const id = shortOrderId(orderId);
  const html = emailLayout(
    `
    ${emailSection({
      eyebrow: `Pedido #${id}`,
      title: 'Seu link para abrir o pedido',
      html: `
        ${emailParagraph('Você pediu para abrir este pedido em outro aparelho. É só tocar no botão: ele abre o pedido direto, sem senha.')}
        ${emailCta('Abrir meu pedido', url)}
        ${emailParagraph('O link vale por 24 horas e só funciona para este pedido. Se não foi você que pediu, pode ignorar este e-mail.', { muted: true })}`,
    })}
    ${emailSignature()}`,
    { preheader: `Abra o pedido #${id} em qualquer aparelho. O link vale por 24 horas.` },
  );
  return {
    subject: `Link para abrir o pedido #${id} | ${STORE_NAME}`,
    html,
    text: [
      `Você pediu para abrir o pedido #${id} em outro aparelho. Use o link abaixo (vale por 24 horas):`,
      url,
      '',
      'Se não foi você que pediu, pode ignorar este e-mail.',
    ].join('\n'),
  };
}
