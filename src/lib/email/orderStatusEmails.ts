import { paymentWindowLabel } from '@/lib/orders/paymentWindow';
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
  type EmailItem,
  type EmailMoney,
} from './layout';
import { PIX_QR_CID, type EmailPayload, pixQrAttachment, type OrderDoc, orderUrl } from './orderEmailBase';

/** Mesma conta de dias úteis do checkout ("Recebe sex., 30/10"). */
export { addBusinessDays };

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
    ? `Você recebe outro e-mail quando ele estiver pronto para retirada na loja${pickup.address ? `, em ${pickup.address}` : ''}.`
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
    text: [`Olá, ${name}! Seu pedido #${id} está sendo separado. ${nextStep}`, '', 'Acompanhe o pedido:', url].join(
      '\n',
    ),
  };
}

/** Retirada na loja: separado e embalado, o cliente já pode buscar. */
export function buildReadyForPickup(order: OrderDoc, name: string, address: string, link?: string): EmailPayload {
  const id = shortOrderId(order.id);
  const url = link ?? orderUrl(order);
  const how = `Venha buscar no horário de funcionamento e diga o número do pedido: #${id}.`;
  const html = emailLayout(
    `
    ${emailSection({
      eyebrow: `Pedido #${id}`,
      title: 'Pronto para retirar',
      html: `
        ${emailParagraph(`Olá, <strong>${escapeHtml(name)}</strong>! Seu pedido está separado e esperando por você na loja.`)}
        ${address ? emailCallout(`<p style="margin:0 0 4px;font-size:13px;color:#7A6656;">Onde retirar</p><p style="margin:0;font-size:15px;color:#1E1208;">${escapeHtml(address)}</p>`) : ''}
        ${emailParagraph(how, { muted: true })}
        ${emailItemsTable(order)}
        ${emailCta('Ver pedido e horários', url)}`,
    })}
    ${emailSignature()}`,
    { preheader: 'Seu pedido está separado e esperando por você na loja.' },
  );
  return {
    subject: orderSubject(id, 'pronto para retirar'),
    html,
    text: [
      `Olá, ${name}! Seu pedido #${id} está separado e esperando por você na loja.`,
      ...(address ? [`Onde retirar: ${address}`] : []),
      how,
      '',
      'Pedido e horários da loja:',
      url,
    ].join('\n'),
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
  // Entrega expressa: o "código" é o link do mapa. Antes ele saía em letra
  // de código, grande e quebrado em várias linhas, como se fosse para copiar.
  const codeIsLink = Boolean(code && trackingUrl && code === trackingUrl);
  const trackingBlock = code
    ? emailCallout(
        codeIsLink
          ? `
      <p style="margin:0 0 4px;font-size:13px;color:#7A6656;">${escapeHtml(carrierLabel)}</p>
      <p style="margin:0;"><a href="${emailHref(code)}" style="font-size:15px;color:#9A4A28;text-decoration:none;font-weight:bold;">Acompanhar a entrega no mapa</a></p>`
          : `
      <p style="margin:0 0 4px;font-size:13px;color:#7A6656;">Código de rastreio · ${escapeHtml(carrierLabel)}</p>
      <p style="margin:0;font-family:monospace;font-size:18px;font-weight:bold;color:#1E1208;letter-spacing:.12em;">${escapeHtml(code)}</p>
      ${trackingUrl ? `<p style="margin:8px 0 0;"><a href="${emailHref(trackingUrl)}" style="font-size:13px;color:#9A4A28;text-decoration:none;font-weight:bold;">Rastrear envio</a></p>` : ''}`,
      )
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
    text: [
      `Olá, ${name}! Seu pedido #${id} saiu e está a caminho.`,
      ...(eta ? [`Previsão de entrega: até ${eta}.`] : []),
      ...(codeIsLink ? ['', `${carrierLabel}, acompanhe no mapa:`, code] : []),
      ...(code && !codeIsLink
        ? [
            '',
            `Código de rastreio (${carrierLabel}): ${code}`,
            ...(trackingUrl ? ['Rastrear envio:', trackingUrl] : []),
          ]
        : []),
      '',
      'Acompanhe o pedido:',
      url,
    ].join('\n'),
  };
}

/** `hidden`: produtos que saíram do site; a página deles não abre para avaliar. */
export function buildDelivered(order: OrderDoc, name: string, link?: string, hidden: string[] = []): EmailPayload {
  const id = shortOrderId(order.id);
  const url = link ?? orderUrl(order);
  // Avaliação é feita na página do produto; com mais de um produto, a lista
  // de pedidos tem um "Avaliar" para cada um. Convidado (link de acesso)
  // não tem senha: fora do aparelho da compra, a página do produto não
  // mostrava o formulário e Minha conta pedia login. Ele entra pelo pedido.
  const productIds = [...new Set(order.items.map(i => (i as { productId?: string }).productId))].filter(
    pid => pid && !hidden.includes(pid),
  );
  const canReview = hidden.length === 0 || productIds.length > 0;
  const reviewUrl =
    link || (productIds.length === 1 ? `${BASE_URL}/produtos/${productIds[0]}#avaliar` : `${BASE_URL}/conta/pedidos`);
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
        ${
          canReview
            ? `<div style="padding-top:20px;">${emailParagraph('Sua avaliação ajuda outras pessoas a escolher e leva menos de um minuto.', { muted: true })}</div>
        ${emailCta('Avaliar minha compra', reviewUrl)}`
            : ''
        }
        ${emailCta('Ver detalhes do pedido', url, { secondary: canReview })}`,
    })}
    ${emailSignature()}`,
    { preheader: canReview ? `${arrivedLine} Conta pra gente o que achou?` : arrivedLine },
  );
  return {
    subject: orderSubject(id, pickup ? 'retirado' : 'entregue'),
    html,
    text: [
      `Olá, ${name}! ${arrivedLine} Esperamos que você ame seus novos lençóis.`,
      'Se algo não estiver certo, é só responder este e-mail que a gente resolve.',
      '',
      ...(canReview ? ['Avalie sua compra (leva menos de um minuto):', reviewUrl, ''] : []),
      'Detalhes do pedido:',
      url,
    ].join('\n'),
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
    ? `${pickup ? 'Retirada na loja' : order.delivery.label.replace('Entrega hoje · ', '')}${eta ? `, previsão até ${eta}` : ''}.`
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
export function buildPixExpired(
  order: Pick<Order, 'id' | 'totalCents'> & { troca?: unknown },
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
      title: 'O PIX expirou',
      html: `
        ${emailParagraph(`Olá, <strong>${escapeHtml(name)}</strong>. O código PIX do seu pedido (${total}) venceu, mas você ainda pode pagar: gere um novo código na página do pedido.`)}
        ${emailParagraph(`O pedido é cancelado automaticamente se não for pago em até ${paymentWindowLabel(order)} após a criação.`, { muted: true })}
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
      `O pedido será cancelado automaticamente se não for pago em ${paymentWindowLabel(order)} após a criação.`,
    ].join('\n'),
  };
}

// Cancelamento, reembolso, lembrete e acesso de convidado: orderRefundEmails.ts.
export {
  buildCancelled,
  buildWithdrawalReceived,
  buildPaymentReminder,
  buildRefunded,
  buildDuplicateRefunded,
  buildGuestAccess,
} from './orderRefundEmails';
