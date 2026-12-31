import { SIZE_LABEL } from '@/lib/catalog/productOptions';
import { orderBreakdown } from '@/lib/orders/orderBreakdown';
import { escapeHtml } from '@/lib/shared/html';
import { formatCurrency } from '@/lib/utils/format';

/**
 * Layout único dos e-mails pro cliente. Antes havia três (cabeçalho claro de
 * 600px, cabeçalho marrom de 480px em Georgia e um terceiro solto no
 * webhook) e cada e-mail parecia de uma loja diferente.
 */

export const STORE_NAME = 'Mikma Lençóis';
export const BASE_URL = process.env.NEXT_PUBLIC_BASE_URL ?? 'https://mikma.com.br';
/** Endereço que recebe as respostas dos clientes (replyTo dos e-mails de pedido). */
export const CONTACT_EMAIL = process.env.EMAIL_CONTATO_ADDRESS || 'contato@mikma.com.br';

/** "Pedido #AB12CD34 confirmado | Mikma Lençóis" (antes: ", Mikma Lençóis", que lia como vocativo). */
export function orderSubject(shortId: string, what: string): string {
  return `Pedido #${shortId} ${what} | ${STORE_NAME}`;
}

export function shortOrderId(orderId: string): string {
  return orderId.slice(-8).toUpperCase();
}

// Cores de texto com contraste AA (≥4,5:1) sobre o creme e o branco: os
// cinzas antigos (#9C8B7C, #B09C8C) ficavam em 2,3 a 3,3:1.
const MUTED = '#705A48';
const SOFT = '#7A6656';
const LINK = '#9A4A28';
// Links do rodapé com área de toque de verdade: o texto de 12 px dava um
// alvo de 15 px de altura, difícil de acertar com o dedo.
const FOOT_LINK = `color:${LINK};text-decoration:none;display:inline-block;padding:6px 0;`;

/**
 * Modo escuro de quem respeita o color-scheme (Apple Mail, iOS, Outlook do
 * Mac, Thunderbird): fundo escuro de verdade, logo branco e botão claro.
 * Antes eles escureciam o e-mail por conta própria e o logo (preto, fundo
 * transparente) sumia no fundo escuro. As cores de texto saem dos estilos
 * inline (seletor de atributo), então valem também nos blocos montados em
 * cada e-mail. O fundo branco do QR do PIX fica: o leitor precisa dele.
 * Quem inverte as cores sem perguntar (app do Gmail) ignora isto; para ele
 * o logo tem o fundo creme embutido na imagem e continua legível.
 */
const DARK_CSS =
  '@media (prefers-color-scheme: dark){' +
  '.e-bg{background:#17110C!important}' +
  '.e-card{background:#221A13!important}' +
  '.e-callout{background:#2C2219!important}' +
  '.e-logo{display:none!important}' +
  '.e-logo-escuro{display:block!important}' +
  '.e-btn{background:#F1E9E0!important}' +
  '.e-btn-a{color:#1E1208!important}' +
  '.e-btn2{border-color:#F1E9E0!important}' +
  '.e-btn2-a{color:#F1E9E0!important}' +
  '[style*="color:#1E1208"]{color:#F1E9E0!important}' +
  '[style*="color:#2C1F14"]{color:#E6DCD1!important}' +
  '[style*="color:#705A48"]{color:#C9B8A8!important}' +
  '[style*="color:#7A6656"]{color:#BFAE9E!important}' +
  '[style*="color:#9A4A28"]{color:#E3A27C!important}' +
  '[style*="color:#2F6B3F"]{color:#8FD19E!important}' +
  '[style*="#F0EBE1"]{border-color:#3A2E24!important}' +
  '}';

/**
 * Endereço para href de e-mail: só http(s) e mailto, já escapado para o
 * atributo. escapeHtml sozinho deixava passar "javascript:" e "data:", que
 * alguns clientes de e-mail (e a versão no navegador) abrem ao clicar.
 */
export function emailHref(url: string): string {
  const u = String(url ?? '').trim();
  return /^(https?:\/\/|mailto:)/i.test(u) ? escapeHtml(u) : '#';
}

interface LayoutOptions {
  /** Texto pequeno extra no rodapé (ex: aviso de e-mail automático nos e-mails de conta). */
  footerNote?: string;
  /** Rodapé convida a responder (e-mails de pedido têm replyTo pro contato). */
  replyHint?: boolean;
  /**
   * Prévia que a caixa de entrada mostra ao lado do assunto. Sem ela o
   * Gmail mostrava "Mikma Lençóis BLUMENAU, SC PEDIDO #…".
   */
  preheader?: string;
  /** Link de descadastro (e-mails não essenciais, lib/email/unsubscribe.ts). */
  unsubscribeUrl?: string;
}

export function emailLayout(
  body: string,
  { footerNote, replyHint = true, preheader, unsubscribeUrl }: LayoutOptions = {},
): string {
  // Espaços invisíveis depois da prévia: impedem o cliente de completar a
  // linha com o começo do corpo do e-mail.
  const preheaderHtml = preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#F5F0EB;opacity:0;">${escapeHtml(preheader)}${'&#8199;&#65279;&#847; '.repeat(40)}</div>`
    : '';
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta name="color-scheme" content="light dark"/><meta name="supported-color-schemes" content="light dark"/><title>${STORE_NAME}</title><style>${DARK_CSS}</style></head>
<body class="e-bg" style="margin:0;padding:0;background:#F5F0EB;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
${preheaderHtml}
<table role="presentation" class="e-bg" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F0EB;padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">

  <tr><td style="padding:0 4px 20px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td><a href="${BASE_URL}" style="text-decoration:none;"><img class="e-logo" src="${BASE_URL}/logo-email.png" width="144" height="54" alt="${STORE_NAME}" style="display:block;border:0;border-radius:8px;width:144px;height:54px;margin:-7px 0;font-family:Georgia,serif;font-size:18px;line-height:54px;color:#1E1208;"/><!--[if !mso]><!--><img class="e-logo-escuro" src="${BASE_URL}/logo-white.png" width="132" height="40" alt="${STORE_NAME}" style="display:none;border:0;width:132px;height:40px;font-family:Georgia,serif;font-size:18px;line-height:40px;color:#F1E9E0;"/><!--<![endif]--></a></td>
      <td align="right"><span style="font-size:12px;color:${MUTED};">Blumenau, SC</span></td>
    </tr></table>
  </td></tr>

  <tr><td class="e-card" style="background:#fff;border-top:3px solid #C4714A;border-radius:0 0 16px 16px;">${body}</td></tr>

  <tr><td style="padding:22px 4px 0;">
    <p style="margin:0;font-size:12px;color:${MUTED};text-align:center;line-height:1.7;">
      ${replyHint ? 'Dúvidas? Responda este e-mail ou escreva para ' : 'Dúvidas? Escreva para '}<a href="mailto:${CONTACT_EMAIL}" style="${FOOT_LINK}">${CONTACT_EMAIL}</a>
      <br><a href="${BASE_URL}" style="${FOOT_LINK}">mikma.com.br</a>
      ${footerNote ? `<br><span style="color:${MUTED};">${escapeHtml(footerNote)}</span>` : ''}
      ${unsubscribeUrl ? `<br><a href="${emailHref(unsubscribeUrl)}" style="${FOOT_LINK}text-decoration:underline;">Não quero mais receber estes e-mails</a>` : ''}
    </p>
  </td></tr>

</table>
</td></tr>
</table>
</body>
</html>`;
}

/**
 * Bloco de conteúdo com o "eyebrow" (ex: Pedido #X), título e parágrafos.
 * eyebrow e title são TEXTO e saem escapados aqui (o título leva o nome do
 * cliente); só `html` é HTML, e quem monta escapa o que vier de fora.
 */
export function emailSection({ eyebrow, title, html }: { eyebrow?: string; title: string; html: string }): string {
  return `<div style="padding:32px 28px 8px;">
    ${eyebrow ? `<p style="margin:0 0 6px;font-size:13px;color:${SOFT};">${escapeHtml(eyebrow)}</p>` : ''}
    <h1 style="margin:0 0 18px;font-family:Georgia,serif;font-size:26px;font-weight:normal;color:#1E1208;line-height:1.2;">${escapeHtml(title)}</h1>
    ${html}
  </div>`;
}

export function emailParagraph(html: string, { muted = false }: { muted?: boolean } = {}): string {
  return `<p style="margin:0 0 14px;font-size:${muted ? 14 : 15}px;color:${muted ? '#705A48' : '#2C1F14'};line-height:1.7;">${html}</p>`;
}

/** Botão principal em tinta escura (o terracota com texto branco ficava em 3,6:1). Rótulo é texto (escapado). */
export function emailCta(label: string, url: string, { secondary = false }: { secondary?: boolean } = {}): string {
  if (secondary) {
    return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:10px 0 8px;">
    <tr><td class="e-btn2" style="border:1px solid #1E1208;border-radius:999px;">
      <a class="e-btn2-a" href="${emailHref(url)}" style="display:inline-block;padding:13px 28px;font-size:14px;font-weight:bold;color:#1E1208;text-decoration:none;letter-spacing:.02em;">${escapeHtml(label)}</a>
    </td></tr>
  </table>`;
  }
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 8px;">
    <tr><td class="e-btn" style="background:#1E1208;border-radius:999px;">
      <a class="e-btn-a" href="${emailHref(url)}" style="display:inline-block;padding:14px 30px;font-size:14px;font-weight:bold;color:#fff;text-decoration:none;letter-spacing:.02em;">${escapeHtml(label)}</a>
    </td></tr>
  </table>`;
}

/** Caixa de destaque (código de rastreio, código PIX, aviso). */
export function emailCallout(html: string): string {
  return `<div class="e-callout" style="background:#F5F0EB;padding:16px 18px;margin:18px 0;border-left:3px solid #C4714A;border-radius:0 12px 12px 0;">${html}</div>`;
}

export function emailSignature(): string {
  return `<div style="padding:18px 28px 26px;border-top:1px solid #F0EBE1;margin-top:16px;">
    <p style="margin:0;font-size:12px;color:${MUTED};line-height:1.6;">
      <strong style="color:#1E1208;">${STORE_NAME}</strong> · Lençóis direto da fábrica
    </p>
  </div>`;
}

export interface EmailItem {
  productName: string;
  quantity: number;
  unitPrice: number;
  variant?: { size?: string; color?: string; colorName?: string; fabric?: string };
}

/** Valores do pedido gravados em create-pix/create-checkout (todos opcionais em pedidos antigos). */
export interface EmailMoney {
  productsCents?: number;
  shippingCents?: number;
  pixDiscountCents?: number;
  couponDiscountCents?: number;
  discountCents?: number;
  couponCode?: string;
  /** No cartão, a taxa que entrou por cima do total. */
  payment?: { method?: string; cardFeeCents?: number } | null;
}

interface EmailOrderTotals extends EmailMoney {
  items: EmailItem[];
  totalCents: number;
}

/** "Casal · Terracota": tamanho legível e nome da cor (nunca o hex). O tecido
 * não entra: tudo é malha 100% algodão (pedidos antigos podem ter outro). */
function itemMeta(v: EmailItem['variant']): string {
  if (!v) return '';
  return [v.size ? (SIZE_LABEL[v.size] ?? v.size) : undefined, v.colorName]
    .filter(Boolean)
    .map(x => escapeHtml(String(x)))
    .join(' · ');
}

/**
 * Linhas da conta (Subtotal, Frete, descontos) que fecham com o Total, igual
 * à página do pedido. Antes a tabela listava os itens e um Total com o frete
 * embutido, e a soma não batia. Em pedido sem os valores separados, a
 * diferença entra como frete (se positiva) ou desconto (se negativa).
 */
function orderTotalsRows(
  order: EmailOrderTotals,
): Array<{ label: string; cents: number; free?: boolean; discount?: boolean }> {
  const products = order.productsCents ?? order.items.reduce((t, i) => t + i.unitPrice * i.quantity, 0);
  const rows: Array<{ label: string; cents: number; free?: boolean; discount?: boolean }> = [
    { label: 'Subtotal', cents: products },
  ];
  const known =
    order.shippingCents !== undefined ||
    order.discountCents !== undefined ||
    order.pixDiscountCents !== undefined ||
    order.couponDiscountCents !== undefined;
  if (!known) {
    const diff = order.totalCents - products;
    if (diff > 0) rows.push({ label: 'Frete', cents: diff });
    else if (diff < 0) rows.push({ label: 'Descontos', cents: -diff, discount: true });
    else rows.push({ label: 'Frete', cents: 0, free: true });
    return rows;
  }
  const discount = order.discountCents ?? (order.pixDiscountCents ?? 0) + (order.couponDiscountCents ?? 0);
  const shipping = order.shippingCents ?? Math.max(0, order.totalCents - products + discount);
  rows.push(shipping === 0 ? { label: 'Frete', cents: 0, free: true } : { label: 'Frete', cents: shipping });
  const pix = order.pixDiscountCents ?? 0;
  const coupon = order.couponDiscountCents ?? Math.max(0, discount - pix);
  if (pix > 0) rows.push({ label: 'Desconto no PIX', cents: pix, discount: true });
  if (coupon > 0) {
    rows.push({ label: order.couponCode ? `Cupom ${order.couponCode}` : 'Cupom', cents: coupon, discount: true });
  }
  if (order.shippingCents !== undefined) {
    const { cardFee } = orderBreakdown({ ...order, discountCents: discount });
    if (cardFee > 0) rows.push({ label: 'Taxa do cartão', cents: cardFee });
  }
  return rows;
}

export function emailItemsTable(order: EmailOrderTotals): string {
  const rows = order.items
    .map(it => {
      const meta = itemMeta(it.variant);
      return `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid #F0EBE1;font-size:13px;color:#1E1208;">
        ${escapeHtml(it.productName)}<br>
        <span style="font-size:12px;color:${MUTED};">${meta ? `${meta} · ` : ''}${it.quantity}x</span>
      </td>
      <td style="padding:10px 0;border-bottom:1px solid #F0EBE1;font-size:13px;color:#1E1208;text-align:right;white-space:nowrap;vertical-align:top;">
        ${formatCurrency(it.unitPrice * it.quantity)}
      </td>
    </tr>`;
    })
    .join('');
  const totals = orderTotalsRows(order)
    .map(
      (r, i) => `
    <tr>
      <td style="padding:${i === 0 ? 12 : 4}px 0 0;font-size:13px;color:${r.discount ? '#2F6B3F' : MUTED};">${escapeHtml(r.label)}</td>
      <td style="padding:${i === 0 ? 12 : 4}px 0 0;font-size:13px;color:${r.discount ? '#2F6B3F' : MUTED};text-align:right;white-space:nowrap;">${r.free ? 'Grátis' : `${r.discount ? '− ' : ''}${formatCurrency(r.cents)}`}</td>
    </tr>`,
    )
    .join('');
  return `<table width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0 8px;">
    ${rows}
    ${totals}
    <tr>
      <td style="padding:10px 0 0;border-top:1px solid #F0EBE1;font-size:15px;font-weight:bold;color:#1E1208;">Total</td>
      <td style="padding:10px 0 0;border-top:1px solid #F0EBE1;font-size:15px;font-weight:bold;color:#1E1208;text-align:right;white-space:nowrap;">${formatCurrency(order.totalCents)}</td>
    </tr>
  </table>`;
}
