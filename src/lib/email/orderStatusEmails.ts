import type { EmailAttachment } from '@/lib/email/send';
import { escapeHtml } from '@/lib/shared/html';
import { carrierName, trackingUrl as getTrackingUrl } from '@/lib/shipping/carriers';
import { addBusinessDays } from '@/lib/shipping/deliveryDate';
import { formatCurrency, TIME_ZONE } from '@/lib/utils/format';
import type { Order } from '@/types';

import {
  BASE_URL,
  emailCallout,
  emailCta,
  emailHref,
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

interface EmailPayload {
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
}

const PIX_QR_CID = 'pix-qrcode';

/** QR do PIX ("data:image/png;base64,…" da AbacatePay) como imagem embutida no e-mail. */
function pixQrAttachment(dataUrl?: string | null): EmailAttachment | null {
  const m = /^data:image\/(png|jpe?g|gif);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl?.trim() ?? '');
  if (!m) return null;
  const content = Buffer.from(m[2].replace(/\s/g, ''), 'base64');
  if (!content.length) return null;
  const type = m[1] === 'jpg' ? 'jpeg' : m[1];
  return { filename: `qrcode-pix.${m[1]}`, content, contentType: `image/${type}`, contentId: PIX_QR_CID };
}

/** Mesma conta de dias úteis do checkout ("Recebe sex., 30/10"). */
export { addBusinessDays };

// Pedido como vem do Firestore: além do tipo Order, carrega os valores
// separados (frete, descontos) que fecham a conta do e-mail.
type OrderDoc = Order & EmailMoney;

function orderUrl(order: Pick<Order, 'id'>) {
  return `${BASE_URL}/pedidos/${order.id}`;
}

/**
 * Pedido em separação. Na retirada na loja não há despacho: diz onde e como
 * buscar (antes prometia "outro e-mail quando for despachado").
 */
export function buildPreparing(
  order: OrderDoc,
  name: string,
  pickup?: { address: string },
  link?: string,
): EmailPayload {
  const id = shortOrderId(order.id);
  const url = link ?? orderUrl(order);
  const nextStep = pickup
    ? `Ele fica pronto para retirada na loja${pickup.address ? `, em ${pickup.address}` : ''}, no horário de funcionamento. Leve o número do pedido (#${id}).`
    : 'Você recebe outro e-mail assim que ele for despachado.';
  const html = emailLayout(
    `
    ${emailSection({
      eyebrow: `Pedido #${id}`,
      title: 'Pedido em separação',
      html: `
        ${emailParagraph(`Olá, <strong>${escapeHtml(name)}</strong>! Nossa equipe já começou a separar e embalar o seu pedido com todo cuidado.`)}
        ${emailParagraph(escapeHtml(nextStep), { muted: true })}
        ${emailItemsTable(order)}
        ${emailCta('Acompanhar pedido', url)}`,
    })}
    ${emailSignature()}`,
    { preheader: 'Já estamos separando e embalando o seu pedido.' },
  );
  return {
    subject: orderSubject(id, 'em separação'),
    html,
    text: `Olá, ${name}! Seu pedido #${id} está sendo separado. ${nextStep} Acompanhe em: ${url}`,
  };
}

export function buildShipped(order: OrderDoc, name: string, now = new Date(), link?: string): EmailPayload {
  const id = shortOrderId(order.id);
  const url = link ?? orderUrl(order);
  const code = order.delivery?.trackingCode;
  const carrier = order.delivery?.carrier ?? null;
  const trackingUrl = carrier && code ? getTrackingUrl(carrier, code) : null;
  const carrierLabel = carrier ? carrierName(carrier) : 'transportadora';
  // Prazo do transporte (dias úteis), contado a partir do despacho: sem os
  // dias para postar, que já passaram. Pedido antigo só tem o prazo cheio.
  const delivery = order.delivery as { transitDays?: number; estimatedDays?: number } | undefined;
  const days = delivery?.transitDays ?? delivery?.estimatedDays;
  const eta =
    typeof days === 'number' && days > 0
      ? addBusinessDays(now, days).toLocaleDateString('pt-BR', {
          weekday: 'long',
          day: '2-digit',
          month: '2-digit',
          timeZone: TIME_ZONE,
        })
      : null;
  const trackingBlock = code
    ? emailCallout(`
      <p style="margin:0 0 4px;font-size:13px;color:#7A6656;">Código de rastreio · ${escapeHtml(carrierLabel)}</p>
      <p style="margin:0;font-family:monospace;font-size:18px;font-weight:bold;color:#1E1208;letter-spacing:.12em;">${escapeHtml(code)}</p>
      ${trackingUrl ? `<p style="margin:8px 0 0;"><a href="${emailHref(trackingUrl)}" style="font-size:13px;color:#9A4A28;text-decoration:none;font-weight:bold;">Rastrear envio</a></p>` : ''}`)
    : '';
  const html = emailLayout(
    `
    ${emailSection({
      eyebrow: `Pedido #${id}`,
      title: 'Pedido despachado',
      html: `
        ${emailParagraph(`Olá, <strong>${escapeHtml(name)}</strong>! Seu pedido saiu e está a caminho.`)}
        ${eta ? emailParagraph(`<strong>Previsão de entrega:</strong> até ${eta}.`, { muted: true }) : ''}
        ${trackingBlock}
        ${emailItemsTable(order)}
        ${emailCta('Acompanhar pedido', url)}`,
    })}
    ${emailSignature()}`,
    { preheader: eta ? `Seu pedido saiu para entrega. Previsão: até ${eta}.` : 'Seu pedido saiu para entrega.' },
  );
  return {
    subject: orderSubject(id, 'despachado'),
    html,
    text: `Olá, ${name}! Pedido #${id} despachado.${eta ? ` Previsão de entrega: até ${eta}.` : ''}${code ? ` Rastreio: ${code}${trackingUrl ? ` (${trackingUrl})` : ''}.` : ''} Acompanhe em: ${url}`,
  };
}

export function buildDelivered(order: OrderDoc, name: string, link?: string): EmailPayload {
  const id = shortOrderId(order.id);
  const url = link ?? orderUrl(order);
  // Avaliação é feita na página do produto; com mais de um produto, a lista
  // de pedidos tem um "Avaliar" para cada um. Convidado (link de acesso)
  // não tem senha: fora do aparelho da compra, a página do produto não
  // mostrava o formulário e Minha conta pedia login. Ele entra pelo pedido.
  const productIds = [...new Set(order.items.map(i => (i as { productId?: string }).productId).filter(Boolean))];
  const reviewUrl = link
    ? link
    : productIds.length === 1
      ? `${BASE_URL}/produtos/${productIds[0]}#avaliacoes`
      : `${BASE_URL}/conta/pedidos`;
  // Retirada na loja: o cliente buscou, nada "chegou".
  const pickup = order.delivery?.carrier === 'pickup';
  const arrivedLine = pickup ? 'Você retirou seu pedido na loja.' : 'Seu pedido chegou.';
  const html = emailLayout(
    `
    ${emailSection({
      eyebrow: `Pedido #${id}`,
      title: pickup ? 'Pedido retirado' : 'Pedido entregue',
      html: `
        ${emailParagraph(`Olá, <strong>${escapeHtml(name)}</strong>! ${arrivedLine} Esperamos que você ame seus novos lençóis.`)}
        ${emailParagraph('Se algo não estiver certo, é só responder este e-mail que a gente resolve.', { muted: true })}
        ${emailItemsTable(order)}
        <div style="padding-top:20px;">${emailParagraph('Sua avaliação ajuda outras pessoas a escolher e leva menos de um minuto.', { muted: true })}</div>
        ${emailCta('Avaliar minha compra', reviewUrl)}
        ${emailCta('Ver detalhes do pedido', url, { secondary: true })}`,
    })}
    ${emailSignature()}`,
    { preheader: `${arrivedLine} Conta pra gente o que achou?` },
  );
  return {
    subject: orderSubject(id, pickup ? 'retirado' : 'entregue'),
    html,
    text: `Olá, ${name}! Pedido #${id} ${pickup ? 'retirado na loja' : 'entregue'}. Se algo não estiver certo, responda este e-mail. Avalie sua compra: ${reviewUrl}. Pedido: ${url}`,
  };
}

/** Pagamento confirmado (PIX ou cartão). */
export function buildConfirmed(
  order: {
    id: string;
    items: EmailItem[];
    totalCents: number;
    payment: { method: string };
    delivery?: { label?: string; estimatedDays?: number; carrier?: string | null };
  } & EmailMoney,
  name: string,
  now: Date = new Date(),
  /** Convidado: link que já abre o pedido (lib/auth/guestAccess.ts). */
  link?: string,
): EmailPayload {
  const id = shortOrderId(order.id);
  const url = link ?? orderUrl(order);
  const payMethod = order.payment.method === 'pix' ? 'PIX' : 'cartão de crédito';
  // Como e quando chega (o prazo já conta os dias para postar), e o direito
  // de desistir: o cliente guarda o e-mail como comprovante da compra.
  const days = order.delivery?.estimatedDays;
  const pickup = order.delivery?.carrier === 'pickup';
  const eta =
    !pickup && typeof days === 'number' && days > 0
      ? addBusinessDays(now, days).toLocaleDateString('pt-BR', {
          weekday: 'long',
          day: '2-digit',
          month: '2-digit',
          timeZone: TIME_ZONE,
        })
      : null;
  const deliveryLine = order.delivery?.label
    ? `${pickup ? 'Retirada na loja' : order.delivery.label}${eta ? `, previsão até ${eta}` : ''}.`
    : '';
  const withdrawLine =
    'Você pode desistir da compra em até 7 dias depois de receber, sem custo. Veja como em Trocas e Devoluções.';
  const html = emailLayout(
    `
    ${emailSection({
      eyebrow: `Pedido #${id}`,
      title: 'Pedido confirmado',
      html: `
        ${emailParagraph(`Olá, <strong>${escapeHtml(name)}</strong>! Recebemos seu pagamento via ${payMethod} e já estamos preparando seu pedido. Obrigado pela compra!`)}
        ${deliveryLine ? emailParagraph(`<strong>Entrega:</strong> ${escapeHtml(deliveryLine)}`, { muted: true }) : ''}
        ${emailItemsTable(order)}
        ${emailCta('Acompanhar pedido', url)}
        ${emailParagraph(`${withdrawLine.replace('Trocas e Devoluções', `<a href="${BASE_URL}/trocas-e-devolucoes" style="color:#9A4A28;">Trocas e Devoluções</a>`)}`, { muted: true })}`,
    })}
    ${emailSignature()}`,
    { preheader: `Pagamento de ${formatCurrency(order.totalCents)} confirmado. Já estamos preparando tudo.` },
  );
  const lines = order.items.map(i => `${i.quantity}x ${i.productName}, ${formatCurrency(i.unitPrice * i.quantity)}`);
  return {
    subject: orderSubject(id, 'confirmado'),
    html,
    text: [
      `Olá, ${name}!`,
      '',
      `Seu pedido #${id} foi confirmado. Obrigado pela compra!`,
      '',
      'ITENS:',
      ...lines,
      '',
      `Total: ${formatCurrency(order.totalCents)} via ${payMethod}`,
      '',
      ...(deliveryLine ? [`Entrega: ${deliveryLine}`, ''] : []),
      `Acompanhe seu pedido: ${url}`,
      '',
      `${withdrawLine} ${BASE_URL}/trocas-e-devolucoes`,
      '',
      'Qualquer dúvida, responda este e-mail.',
      'Equipe Mikma Lençóis',
    ].join('\n'),
  };
}

/** Pedido criado com PIX gerado, falta pagar. */
export function buildPixPending(
  order: { id: string; items: EmailItem[]; totalCents: number } & EmailMoney,
  name: string,
  pix: { copyPaste: string; expiresAt?: string | Date | null; qrCode?: string | null },
  /** Convidado: link que já abre o pedido em qualquer aparelho (lib/auth/guestAccess.ts). */
  link?: string,
): EmailPayload {
  const qr = pixQrAttachment(pix.qrCode);
  const id = shortOrderId(order.id);
  const url = link ?? orderUrl(order);
  const exp = pix.expiresAt ? new Date(pix.expiresAt) : null;
  const expLabel =
    exp && !Number.isNaN(exp.getTime())
      ? exp.toLocaleString('pt-BR', {
          timeZone: TIME_ZONE,
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null;
  const html = emailLayout(
    `
    ${emailSection({
      eyebrow: `Pedido #${id}`,
      title: 'Recebemos seu pedido',
      html: `
        ${emailParagraph(`Olá, <strong>${escapeHtml(name)}</strong>! Falta só o pagamento via PIX para confirmar. Total: <strong>${formatCurrency(order.totalCents)}</strong>.`)}
        ${
          qr
            ? `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 16px;">
          <tr><td align="center" style="padding:12px;background:#FFFFFF;border:1px solid #F0EBE1;border-radius:12px;">
            <img src="cid:${PIX_QR_CID}" width="200" height="200" alt="QR Code do PIX de ${formatCurrency(order.totalCents)}" style="display:block;width:200px;height:200px;border:0;">
          </td></tr>
          <tr><td align="center" style="padding-top:8px;font-size:12px;color:#705A48;">Abra o app do banco, escolha Pix, depois Ler QR Code, e aponte a câmera.</td></tr>
        </table>`
            : ''
        }
        ${emailCallout(`
          <p style="margin:0 0 6px;font-size:13px;color:#7A6656;">${qr ? 'Ou use o PIX copia e cola' : 'PIX copia e cola'}</p>
          <p style="margin:0;font-family:monospace;font-size:12px;color:#1E1208;word-break:break-all;line-height:1.5;">${escapeHtml(pix.copyPaste)}</p>
          ${expLabel ? `<p style="margin:10px 0 0;font-size:12px;color:#705A48;">Válido até ${expLabel}. Depois disso, gere um novo código na página do pedido.</p>` : ''}`)}
        ${emailParagraph(
          qr
            ? 'Para o copia e cola: no app do banco, escolha Pix, depois Pix copia e cola, e cole o código. A confirmação é automática.'
            : 'No app do seu banco, escolha Pix, depois Pix copia e cola, cole o código e confirme. A confirmação é automática.',
          { muted: true },
        )}
        ${emailItemsTable(order)}
        ${emailCta(qr ? 'Ver pedido' : 'Ver pedido e QR Code', url)}`,
    })}
    ${emailSignature()}`,
    { preheader: `Falta só o PIX: ${formatCurrency(order.totalCents)}${expLabel ? `, válido até ${expLabel}` : ''}.` },
  );
  return {
    subject: orderSubject(id, 'recebido, falta o PIX'),
    html,
    ...(qr ? { attachments: [qr] } : {}),
    text: [
      `Olá, ${name}! Recebemos seu pedido #${id}. Falta só o pagamento via PIX (${formatCurrency(order.totalCents)}).`,
      '',
      'PIX copia e cola:',
      pix.copyPaste,
      '',
      ...(expLabel ? [`Válido até ${expLabel}. Depois disso, gere um novo código na página do pedido.`, ''] : []),
      `Ver pedido e QR Code: ${url}`,
    ].join('\n'),
  };
}

/** PIX venceu sem pagamento: oferece gerar outro. */
export function buildPixExpired(order: Pick<Order, 'id' | 'totalCents'>, name: string, link?: string): EmailPayload {
  const id = shortOrderId(order.id);
  const url = link ?? orderUrl(order);
  const total = formatCurrency(order.totalCents);
  const html = emailLayout(
    `
    ${emailSection({
      eyebrow: `Pedido #${id}`,
      title: 'O PIX expirou',
      html: `
        ${emailParagraph(`Olá, <strong>${escapeHtml(name)}</strong>. O código PIX do seu pedido (${total}) venceu, mas você ainda pode pagar: gere um novo código na página do pedido.`)}
        ${emailParagraph('O pedido é cancelado automaticamente se não for pago em até 48h após a criação.', { muted: true })}
        ${emailCta('Gerar novo PIX', url)}`,
    })}
    ${emailSignature()}`,
    { preheader: `O PIX venceu, mas dá para gerar um novo código para o pedido de ${total}.` },
  );
  return {
    subject: orderSubject(id, 'com PIX expirado'),
    html,
    text: [
      `Olá, ${name}.`,
      '',
      `O tempo para pagamento do pedido #${id} (${total}) expirou. Você ainda pode pagar: acesse o pedido e gere um novo código PIX.`,
      '',
      `Acessar pedido: ${url}`,
      '',
      'O pedido será cancelado automaticamente se não for pago em 48h após a criação.',
    ].join('\n'),
  };
}

/** Pedido cancelado com o pacote já a caminho. */
const IN_TRANSIT =
  'O pacote já tinha saído para entrega. Se ele chegar, recuse o recebimento; se já tiver recebido, responda este e-mail que combinamos a devolução, sem custo para você.';

/** Pedido cancelado (pela loja ou pelo cliente). */
export function buildCancelled(
  order: { id: string; items: EmailItem[]; totalCents: number } & EmailMoney,
  name: string,
  {
    refund,
    byCustomer = false,
    reason,
    emTransito = false,
  }: { refund: boolean; byCustomer?: boolean; reason?: string; emTransito?: boolean },
  /** Convidado: link que já abre o pedido (lib/auth/guestAccess.ts). */
  link?: string,
): EmailPayload {
  const id = shortOrderId(order.id);
  const url = link ?? orderUrl(order);
  const total = formatCurrency(order.totalCents);
  const intro = byCustomer
    ? `Olá, <strong>${escapeHtml(name)}</strong>. Confirmamos o cancelamento do seu pedido #${id}, como você pediu.`
    : `Olá, <strong>${escapeHtml(name)}</strong>. Seu pedido #${id} foi cancelado.`;
  const money = refund
    ? `O valor de <strong>${total}</strong> será devolvido pelo mesmo meio de pagamento.`
    : 'Nenhuma cobrança foi feita.';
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
      preheader: refund
        ? `Pedido cancelado. O valor de ${total} será devolvido.`
        : 'Pedido cancelado. Nenhuma cobrança foi feita.',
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
      refund ? `O valor de ${total} será devolvido pelo mesmo meio de pagamento.` : 'Nenhuma cobrança foi feita.',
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
  order: { id: string; items: EmailItem[]; totalCents: number } & EmailMoney,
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
  const refundLine = `Vamos cancelar o pedido e devolver todo o valor pago, ${total}, frete incluso, pelo mesmo meio de pagamento.`;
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
    { preheader: `Vamos cancelar o pedido e devolver ${total}.` },
  );
  return {
    subject: orderSubject(id, 'desistência recebida'),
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
  method: 'card' | 'pix' | 'outro',
  link?: string,
): EmailPayload {
  const id = shortOrderId(order.id);
  const url = link ?? orderUrl(order);
  const total = formatCurrency(order.totalCents);
  const when =
    method === 'card'
      ? 'No cartão, o valor aparece em até duas faturas, conforme o banco.'
      : method === 'pix'
        ? 'No PIX, o valor volta para a conta que fez o pagamento.'
        : 'A devolução foi feita pelo mesmo meio do pagamento.';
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
