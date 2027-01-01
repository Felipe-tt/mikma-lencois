import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { GUEST_EMAIL_LINK_TTL_MS, guestOrderLink } from '@/lib/auth/guestAccess';
import { googleUrl } from '@/lib/content/googleProfile';
import {
  BASE_URL,
  CONTACT_EMAIL,
  emailCta,
  emailHref,
  emailLayout,
  emailParagraph,
  emailSection,
  emailSignature,
  shortOrderId,
} from '@/lib/email/layout';
import { sendEmail, emailEnabled } from '@/lib/email/send';
import { isOptedOut, unsubscribeHeaders, unsubscribeUrl } from '@/lib/email/unsubscribe';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { escapeHtml } from '@/lib/shared/html';

/**
 * Lembrete de avaliação: alguns dias depois da entrega, um e-mail só para
 * quem ainda não avaliou os produtos do pedido. O e-mail de "entregue" já
 * convida a avaliar; este é o único lembrete (o pedido fica marcado com
 * `reviewReminderAt` e nunca recebe outro).
 *
 * Quem comprou sem cadastro não tem senha: o e-mail dele leva o link de
 * acesso do pedido (lib/auth/guestAccess.ts, 7 dias), e ele avalia por ali. Com o
 * link de avaliação do Google nas Configurações, o e-mail também convida a
 * avaliar a loja lá.
 */

const DAY = 24 * 60 * 60 * 1000;
/** Espera depois da entrega: tempo de usar os lençóis. */
const REMINDER_AFTER_DAYS = 5;
/** Entrega mais antiga que isso não recebe lembrete (evita mandar para pedidos velhos). */
const REMINDER_WINDOW_DAYS = 21;
const MAX_PER_RUN = 100;
/** Erros do Resend que dizem respeito ao destinatário: marca o pedido e segue. */
const RECIPIENT_ERRORS = new Set(['validation_error', 'missing_required_field', 'invalid_to_address']);

interface PendingProduct {
  productId: string;
  productName: string;
}

const optOutLine = (url: string) => (url ? `\n\nNão quero mais receber estes e-mails: ${url}` : '');

const googleBlock = (url: string) =>
  emailParagraph('Gostou da loja? Uma avaliação no Google ajuda muito quem está conhecendo a gente.', { muted: true }) +
  emailCta('Avaliar a loja no Google', url, { secondary: true });

/** Para quem comprou sem cadastro: só o convite para avaliar a loja no Google. */
function googleReviewEmail(
  name: string,
  orderId: string,
  url: string,
  optOutUrl = '',
): { subject: string; html: string; text: string } {
  const id = shortOrderId(orderId);
  const html = emailLayout(
    emailSection({
      eyebrow: `Pedido #${id}`,
      title: 'Como estão os seus lençóis?',
      html:
        emailParagraph(
          `Olá, <strong>${escapeHtml(name)}</strong>! Já faz alguns dias que o seu pedido chegou. Se gostou, conta no Google?`,
        ) +
        emailParagraph('Sua avaliação ajuda outras pessoas a conhecer a loja e leva menos de um minuto.', {
          muted: true,
        }) +
        emailCta('Avaliar a loja no Google', url),
    }) + emailSignature(),
    {
      preheader: 'Leva menos de um minuto e ajuda outras pessoas a conhecer a loja.',
      footerNote: 'Este é o único lembrete de avaliação deste pedido.',
      unsubscribeUrl: optOutUrl || undefined,
    },
  );
  const text = `Olá, ${name}! Já faz alguns dias que o seu pedido #${id} chegou. Se gostou, conta no Google: ${url}

Este é o único lembrete de avaliação deste pedido.${optOutLine(optOutUrl)}`;
  return { subject: 'O que achou da sua compra?', html, text };
}

/**
 * `accessUrl`: convidado. Os links vão para o pedido (que abre sem senha) e
 * ele avalia de lá; na página do produto, sem a sessão, não teria como.
 */
export function reviewReminderEmail(
  name: string,
  orderId: string,
  products: PendingProduct[],
  googleReviewUrl = '',
  accessUrl = '',
  optOutUrl = '',
): { subject: string; html: string; text: string } {
  const id = shortOrderId(orderId);
  const one = products.length === 1;
  const links = products.map(p => ({
    ...p,
    url: accessUrl || `${BASE_URL}/produtos/${encodeURIComponent(p.productId)}#avaliar`,
  }));
  const list = one
    ? ''
    : `<ul style="margin:0 0 16px;padding-left:20px;">${links
        .map(
          p =>
            `<li style="margin:0 0 8px;"><a href="${emailHref(p.url)}" style="color:inherit;">${escapeHtml(p.productName)}</a></li>`,
        )
        .join('')}</ul>`;
  const html = emailLayout(
    emailSection({
      eyebrow: `Pedido #${id}`,
      title: 'Como estão os seus lençóis?',
      html:
        emailParagraph(
          `Olá, <strong>${escapeHtml(name)}</strong>! Já faz alguns dias que o seu pedido chegou. Conta pra gente o que achou${one ? ` de <strong>${escapeHtml(links[0].productName)}</strong>` : ''}?`,
        ) +
        emailParagraph('Sua avaliação ajuda outras pessoas a escolher e leva menos de um minuto.', { muted: true }) +
        list +
        (one || accessUrl
          ? emailCta('Avaliar minha compra', links[0].url)
          : emailCta('Ver meus pedidos', `${BASE_URL}/conta/pedidos`)) +
        (googleReviewUrl ? googleBlock(googleReviewUrl) : ''),
    }) + emailSignature(),
    {
      preheader: 'Leva menos de um minuto e ajuda outras pessoas a escolher.',
      footerNote: 'Este é o único lembrete de avaliação deste pedido.',
      unsubscribeUrl: optOutUrl || undefined,
    },
  );
  const text =
    `Olá, ${name}! Já faz alguns dias que o seu pedido #${id} chegou. Conta pra gente o que achou:\n\n` +
    links.map(p => `${p.productName}: ${p.url}`).join('\n') +
    (googleReviewUrl ? `\n\nGostou da loja? Avalie no Google: ${googleReviewUrl}` : '') +
    '\n\nEste é o único lembrete de avaliação deste pedido.' +
    optOutLine(optOutUrl);
  // "de" sem artigo: o nome do produto pode ser masculino ou feminino
  // ("Fronha Avulsa"), e "do" errava o gênero.
  return { subject: one ? `Conte o que achou de ${links[0].productName}` : 'O que achou da sua compra?', html, text };
}

interface OrderItem {
  productId?: string;
  productName?: string;
  sku?: string;
  quantity?: number;
}

/**
 * Produtos que continuam com o cliente: tira os de devolução (não recusada)
 * que voltaram por inteiro. Antes o lembrete pedia avaliação do lençol que o
 * cliente já tinha devolvido. A peça trocada também sai: o lembrete dela vai
 * no pedido da peça nova (antes vinham dois do mesmo lençol).
 */
function productsKeptByCustomer(
  items: OrderItem[],
  returns: Array<{
    status?: string;
    type?: string;
    reenvioOrderId?: string;
    items?: Array<{ sku?: string; quantity?: number }>;
  }>,
): Map<string, string> {
  const returned = new Map<string, number>();
  for (const d of returns) {
    if (d.status === 'recusada' || (d.type !== 'devolucao' && !d.reenvioOrderId)) continue;
    for (const i of d.items ?? []) if (i.sku) returned.set(i.sku, (returned.get(i.sku) ?? 0) + (i.quantity ?? 0));
  }
  const kept = new Map<string, string>();
  for (const it of items) {
    if (!it.productId) continue;
    const keeps = !it.sku || (returned.get(it.sku) ?? 0) < (it.quantity ?? 1);
    if (keeps) kept.set(it.productId, it.productName || 'seu produto');
  }
  return kept;
}

function toMillis(v: unknown): number {
  if (!v) return NaN;
  if (typeof v === 'string') return Date.parse(v);
  if (v instanceof Date) return v.getTime();
  const ts = v as { toMillis?: () => number };
  return typeof ts.toMillis === 'function' ? ts.toMillis() : NaN;
}

const PAGE = 200;
const MAX_PAGES = 25;

/**
 * Pedidos entregues na janela, em páginas. Antes eram só os 500 primeiros
 * (os mais antigos, já lembrados e marcados): com mais de 500 entregas na
 * janela, os mais novos nunca recebiam o convite para avaliar.
 */
async function* deliveredBetween(oldest: Date, newest: Date) {
  const base = adminDb
    .collection('orders')
    .where('status', '==', 'delivered')
    .where('delivery.deliveredAt', '>=', oldest)
    .where('delivery.deliveredAt', '<=', newest)
    .orderBy('delivery.deliveredAt');
  let last: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await (last ? base.startAfter(last) : base).limit(PAGE).get();
    yield* page.docs;
    if (page.size < PAGE) return;
    last = page.docs[page.docs.length - 1];
  }
}

export async function sendReviewReminders(
  now = new Date(),
): Promise<{ checked: number; sent: number; skipped: number; errors: number }> {
  const result = { checked: 0, sent: 0, skipped: 0, errors: 0 };
  if (!emailEnabled()) return result;

  const newest = new Date(now.getTime() - REMINDER_AFTER_DAYS * DAY);
  const oldest = new Date(now.getTime() - REMINDER_WINDOW_DAYS * DAY);
  const store = (await adminDb.collection('settings').doc('store').get()).data() as
    { googleReviewUrl?: string } | undefined;
  const googleReview = googleUrl(store?.googleReviewUrl);
  for await (const doc of deliveredBetween(oldest, newest)) {
    if (result.sent >= MAX_PER_RUN) break;
    const order = doc.data() as {
      userId?: string;
      reviewReminderAt?: unknown;
      items?: OrderItem[];
      delivery?: { deliveredAt?: unknown };
      troca?: { origemOrderId?: string } | null;
    };
    if (order.reviewReminderAt) continue;
    const delivered = toMillis(order.delivery?.deliveredAt);
    if (!(delivered >= oldest.getTime() && delivered <= newest.getTime())) continue;
    result.checked++;
    const mark = (reason: string) =>
      doc.ref.update({ reviewReminderAt: now.toISOString(), reviewReminderResult: reason }).catch(() => {});

    try {
      const returns = await adminDb.collection('returns').where('orderId', '==', doc.id).get();
      const products = productsKeptByCustomer(
        order.items ?? [],
        returns.docs.map(d => d.data()),
      );
      if (!products.size && returns.size) {
        result.skipped++;
        await mark('devolvido');
        continue;
      }
      // Peça nova de uma troca: o que ele já avaliou na compra original não se pede de novo.
      const orderIds = [doc.id, order.troca?.origemOrderId].filter((id): id is string => !!id);
      const reviewed = await adminDb.collection('reviews').where('orderId', 'in', orderIds).get();
      for (const r of reviewed.docs) products.delete(String(r.data().productId));
      if (!products.size || !order.userId) {
        result.skipped++;
        await mark(products.size ? 'sem conta' : 'ja avaliado');
        continue;
      }

      // Produto escondido ou apagado: o link de avaliar caía em "não encontrado".
      for (const id of [...products.keys()]) {
        const product = await adminDb.collection('products').doc(id).get();
        if (product.data()?.active !== true) products.delete(id);
      }
      if (!products.size) {
        result.skipped++;
        await mark('fora do site');
        continue;
      }

      const user = await adminAuth.getUser(order.userId).catch(() => null);
      const profile = (await adminDb.collection('users').doc(order.userId).get()).data() as
        { email?: string; name?: string; guest?: boolean } | undefined;
      const email = profile?.email || user?.email;
      // Convidado entra pelo link de acesso do pedido e avalia de lá. Sem a
      // marca de convidado (cadastro antigo), só o convite do Google.
      const guest = !!user && !user.providerData.length;
      const accessUrl = guest ? guestOrderLink(doc.id, order.userId, profile, GUEST_EMAIL_LINK_TTL_MS) : undefined;
      if (!user || !email || (guest && !accessUrl && !googleReview)) {
        result.skipped++;
        await mark('sem login');
        continue;
      }
      // Saiu da lista dos e-mails não essenciais (link do rodapé ou o
      // "cancelar inscrição" do Gmail): não recebe o lembrete.
      if (await isOptedOut(email)) {
        result.skipped++;
        await mark('descadastrado');
        continue;
      }

      const name = (profile?.name ?? user.displayName ?? '').split(' ')[0] || 'cliente';
      const pending = [...products].map(([productId, productName]) => ({ productId, productName }));
      const optOutUrl = unsubscribeUrl(email);
      const payload =
        guest && !accessUrl
          ? googleReviewEmail(name, doc.id, googleReview, optOutUrl)
          : reviewReminderEmail(name, doc.id, pending, googleReview, accessUrl, optOutUrl);
      // Marca antes de enviar, numa transação: duas rodadas juntas não
      // mandam dois e-mails, e uma falha ao marcar depois do envio não faz
      // o lembrete sair de novo no dia seguinte.
      const claimed = await adminDb.runTransaction(async tx => {
        const fresh = (await tx.get(doc.ref)).data();
        if (!fresh || fresh.reviewReminderAt) return false;
        tx.update(doc.ref, { reviewReminderAt: now.toISOString(), reviewReminderResult: 'enviando' });
        return true;
      });
      if (!claimed) continue;
      try {
        await sendEmail({
          to: email,
          ...payload,
          from: 'noreply',
          replyTo: CONTACT_EMAIL,
          headers: unsubscribeHeaders(email),
        });
      } catch (err) {
        result.errors++;
        const code = (err as { code?: string }).code ?? '';
        if (!RECIPIENT_ERRORS.has(code)) {
          // Limite ou instabilidade do provedor: libera e tenta de novo amanhã.
          console.error('[review-reminders] envio interrompido', code, err);
          await doc.ref
            .update({ reviewReminderAt: FieldValue.delete(), reviewReminderResult: FieldValue.delete() })
            .catch(e => console.error('[review-reminders] falha ao liberar', doc.id, e));
          return result;
        }
        await mark('email recusado');
        continue;
      }
      await mark('enviado');
      result.sent++;
    } catch (err) {
      result.errors++;
      console.error('[review-reminders] falha no pedido', doc.id, err);
    }
  }
  return result;
}
