import 'server-only';

import { createHash } from 'crypto';

import { FieldValue } from 'firebase-admin/firestore';

import { SIZE_LABEL } from '@/lib/catalog/productOptions';
import {
  emailLayout,
  emailSection,
  emailParagraph,
  emailCta,
  emailSignature,
  BASE_URL,
  CONTACT_EMAIL,
} from '@/lib/email/layout';
import { sendEmail, emailEnabled } from '@/lib/email/send';
import { optedOutAt, unsubscribeHeaders, unsubscribeUrl } from '@/lib/email/unsubscribe';
import { adminDb } from '@/lib/firebase/admin';
import { getPauseNoticeNow } from '@/lib/settings/settings';
import { escapeHtml } from '@/lib/shared/html';

/**
 * "Avise-me quando chegar": pedidos de aviso de uma variação esgotada.
 * Coleção própria (`restockRequests`; `stockAlerts` é do alerta de estoque
 * baixo do painel) e fechada nas regras do Firestore: só o servidor lê e
 * grava. Cada aviso é marcado, mandado uma vez e o registro é apagado.
 */

export const RESTOCK_REQUESTS = 'restockRequests';
/** Pedido sem resposta depois disso é descartado (produto não voltou). */
const MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;
/** Erros do Resend que dizem respeito ao destinatário: contam tentativa. */
const RECIPIENT_ERRORS = new Set(['validation_error', 'missing_required_field', 'invalid_to_address']);

/** Um pedido por variação e e-mail: pedir de novo só atualiza a data. */
export function restockRequestId(productId: string, variantId: string, email: string): string {
  return createHash('sha256')
    .update(`${productId}|${variantId}|${email.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 40);
}

interface RequestDoc {
  productId: string;
  variantId: string;
  email: string;
  createdAt: string;
  attempts?: number;
  claimedAt?: string;
}

export function restockEmail(
  productName: string,
  variantLabel: string,
  productUrl: string,
  optOutUrl = '',
): { subject: string; html: string; text: string } {
  const full = variantLabel ? `${productName} (${variantLabel})` : productName;
  const name = escapeHtml(full);
  return {
    subject: `Voltou ao estoque: ${full}`,
    html: emailLayout(
      emailSection({
        eyebrow: 'Avise-me quando chegar',
        title: 'Voltou ao estoque',
        html:
          emailParagraph(`Boa notícia: <strong>${name}</strong> está disponível de novo.`) +
          // Sem pressa inventada ("unidades limitadas, garanta logo"): só o fato.
          emailParagraph('O aviso não reserva a peça: ela fica para quem finalizar a compra primeiro.', {
            muted: true,
          }) +
          emailCta('Ver o produto', productUrl),
      }) + emailSignature(),
      {
        preheader: `${full} voltou ao estoque`,
        footerNote: 'Você pediu este aviso na página do produto. Ele é enviado uma vez só.',
        unsubscribeUrl: optOutUrl || undefined,
      },
    ),
    text:
      `${full} voltou ao estoque. O aviso não reserva a peça: ela fica para quem finalizar a compra primeiro.\n\nVer o produto:\n${productUrl}\n\nVocê pediu este aviso na página do produto. Ele é enviado uma vez só.` +
      (optOutUrl ? `\n\nNão quero mais receber estes e-mails: ${optOutUrl}` : ''),
  };
}

/** Quantos ids cabem num `where(..., 'in', ...)` do Firestore. */
const IN_CHUNK = 30;

/**
 * Marca o pedido como "enviando" antes de mandar o e-mail, numa transação.
 * Sem isso, e-mail enviado e falha ao apagar o pedido mandava de novo na
 * hora seguinte. Pedido já marcado não é mandado de novo (fica de no máximo
 * uma vez: se a rodada cair entre a marca e o envio, o aviso se perde).
 */
async function claim(ref: FirebaseFirestore.DocumentReference): Promise<RequestDoc | null> {
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const r = snap.data() as RequestDoc | undefined;
    if (!r || r.claimedAt) return null;
    tx.update(ref, { claimedAt: new Date().toISOString() });
    return r;
  });
}

/**
 * Confere os pedidos pendentes e avisa quem pediu uma variação que voltou.
 * Roda de hora em hora. Parte do estoque (só SKUs com unidade livre de
 * produto ativo) e lê só os pedidos desses produtos, em vez de todos. Os
 * vencidos saem por uma consulta pela data. Falha passageira do e-mail
 * encerra a rodada sem gastar tentativa; e-mail recusado conta tentativa
 * (até 5).
 */
export async function notifyRestockRequests(): Promise<{
  checked: number;
  notified: number;
  expired: number;
  errors: number;
}> {
  const result = { checked: 0, notified: 0, expired: 0, errors: 0 };
  if (!emailEnabled()) return result;

  // Vencidos (o produto não voltou em 180 dias): apaga, em páginas.
  const cutoff = new Date(Date.now() - MAX_AGE_MS).toISOString();
  for (let page = 0; page < 20; page++) {
    const snap = await adminDb.collection(RESTOCK_REQUESTS).where('createdAt', '<', cutoff).limit(500).get();
    await Promise.all(snap.docs.map(d => d.ref.delete().catch(() => {})));
    result.expired += snap.size;
    if (snap.size < 500) break;
  }

  // Vendas pausadas: o aviso levava a uma compra que não dava para fazer, e
  // o pedido de aviso era gasto. Espera a loja reabrir.
  if (await getPauseNoticeNow()) return result;

  // SKUs com ao menos uma unidade livre. Meio par de fronha (sobra da troca
  // no solteiro) não dá para comprar: não avisa.
  const inv = await adminDb
    .collection('inventory')
    .where('quantity', '>', 0)
    .select('productId', 'quantity', 'reserved')
    .get();
  const inStock = new Set<string>();
  const productIds = new Set<string>();
  for (const d of inv.docs) {
    const i = d.data() as { productId?: string; quantity?: number; reserved?: number };
    if (!i.productId || (i.quantity ?? 0) - (i.reserved ?? 0) < 1) continue;
    inStock.add(d.id);
    productIds.add(i.productId);
  }

  const ids = [...productIds];
  for (let i = 0; i < ids.length; i += IN_CHUNK) {
    const chunk = ids.slice(i, i + IN_CHUNK);
    let snap: FirebaseFirestore.QuerySnapshot;
    try {
      snap = await adminDb.collection(RESTOCK_REQUESTS).where('productId', 'in', chunk).get();
    } catch (err) {
      result.errors++;
      console.error('[restock] falha ao ler pedidos', err);
      continue;
    }
    const bySku = new Map<string, FirebaseFirestore.QueryDocumentSnapshot[]>();
    for (const d of snap.docs) {
      const r = d.data() as RequestDoc;
      const sku = `${r.productId}_${r.variantId}`;
      if (!r.email || !r.variantId || !inStock.has(sku)) continue;
      bySku.set(sku, [...(bySku.get(sku) ?? []), d]);
    }
    for (const [sku, group] of bySku) {
      const stop = await notifySku(sku, group, result);
      if (stop) return result;
    }
  }
  return result;
}

/** Quantos pedidos esperam por SKU, sem os que já estão sendo avisados. */
export async function countRestockRequests(): Promise<Record<string, number>> {
  const snap = await adminDb
    .collection(RESTOCK_REQUESTS)
    .select('productId', 'variantId', 'claimedAt')
    .limit(2000)
    .get();
  const waiting: Record<string, number> = {};
  for (const d of snap.docs) {
    const r = d.data() as RequestDoc;
    if (r.claimedAt || !r.productId || !r.variantId) continue;
    const sku = `${r.productId}_${r.variantId}`;
    waiting[sku] = (waiting[sku] ?? 0) + 1;
  }
  return waiting;
}

/** Avisa um SKU. Devolve true se a rodada deve parar (provedor instável). */
async function notifySku(
  sku: string,
  group: FirebaseFirestore.QueryDocumentSnapshot[],
  result: { checked: number; notified: number; expired: number; errors: number },
): Promise<boolean> {
  const { productId, variantId } = group[0].data() as RequestDoc;
  try {
    const product = await adminDb.collection('products').doc(productId).get();
    const p = product.data();
    // Mesmo critério da página do produto: só produto ativo aparece.
    if (!p || p.active !== true) return false;
    const v = (p.variants as Array<{ id: string; size?: string; colorName?: string }> | undefined)?.find(
      x => x.id === variantId,
    );
    const label = v
      ? [v.size ? (SIZE_LABEL[v.size] ?? v.size) : '', v.colorName ?? ''].filter(Boolean).join(' · ')
      : '';
    const productName = String(p.name ?? 'Produto');
    // Com a variação: sem ela a página abria na primeira cor com estoque.
    const productUrl = `${BASE_URL}/produtos/${productId}?opcao=${encodeURIComponent(variantId)}`;

    for (const d of group) {
      result.checked++;
      if ((d.data() as RequestDoc).claimedAt) {
        // Já mandado (ou em envio noutra rodada) e não apagado: só limpa.
        await d.ref.delete().catch(() => {});
        continue;
      }
      const pending = d.data() as RequestDoc;
      const outAt = await optedOutAt(pending.email);
      if (outAt !== null && !(pending.createdAt > outAt)) {
        // Saiu da lista dos e-mails não essenciais depois de pedir: não
        // avisa. Pedir o aviso de novo na página do produto (createdAt
        // novo) vale como novo consentimento só para este aviso; o
        // lembrete de avaliação continua bloqueado.
        await d.ref.delete().catch(() => {});
        continue;
      }
      const r = await claim(d.ref);
      if (!r) continue;
      try {
        await sendEmail({
          to: r.email,
          ...restockEmail(productName, label, productUrl, unsubscribeUrl(r.email)),
          replyTo: CONTACT_EMAIL,
          headers: unsubscribeHeaders(r.email),
        });
      } catch (err) {
        result.errors++;
        const code = (err as { code?: string }).code ?? '';
        const attempts = (r.attempts ?? 0) + 1;
        if (!RECIPIENT_ERRORS.has(code)) {
          // Limite ou instabilidade do provedor: solta e tenta na próxima hora.
          await d.ref.update({ claimedAt: FieldValue.delete() }).catch(() => {});
          console.error('[restock] envio interrompido', code, err);
          return true;
        }
        await (attempts >= 5 ? d.ref.delete() : d.ref.update({ attempts, claimedAt: FieldValue.delete() })).catch(
          () => {},
        );
        continue;
      }
      result.notified++;
      // Falha aqui não reenvia: o pedido está marcado e sai na próxima rodada.
      await d.ref.delete().catch(err => console.error('[restock] apagar pedido avisado', err));
    }
  } catch (err) {
    result.errors++;
    console.error('[restock] falha no SKU', sku, err);
  }
  return false;
}
