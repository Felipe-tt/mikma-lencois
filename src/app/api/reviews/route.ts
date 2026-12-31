import { revalidateTag } from 'next/cache';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { getUserSnap } from '@/lib/auth/repository.server';
import {
  createReview,
  deleteReview,
  findReview,
  getReviewSnap,
  setReviewReply,
  updateReview,
} from '@/lib/catalog/repository.server';
import { publicReviewId, shortReviewerName } from '@/lib/catalog/reviews';
import { REPLY_MAX } from '@/lib/catalog/reviewSummary';
import { reviewReplySchema, reviewSchema } from '@/lib/catalog/schema';
import { getOrderSnap } from '@/lib/orders/repository.server';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireTrustedUser, getClientIp, safeJson, tooManyRequests, verifyAuth } from '@/lib/platform/security';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { notifySeller } from '@/lib/push/notifySeller';
import { sanitizeDisplayName } from '@/lib/shared/html';

/** Quem está logado e a avaliação que mandou (criar e mudar usam o mesmo). */
async function reviewFromBuyer(req: NextRequest) {
  const ip = getClientIp(req);
  const decoded = await requireTrustedUser(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;

  if (
    !(await rateLimit(`reviews:ip:${ip}`, 20, 60 * 60 * 1000)) ||
    !(await rateLimit(`reviews:uid:${uid}`, 10, 60 * 60 * 1000))
  ) {
    return tooManyRequests(rateLimitRetryAfter(`reviews:uid:${uid}`));
  }

  const body = await safeJson(req, 4096);
  if (!body.ok) return body.response;

  const parsed = reviewSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 });
  }
  return { uid, tokenName: decoded.name as string | undefined, ...parsed.data };
}

// ── POST /api/reviews, cria avaliação (só compra entregue, 1x por pedido+produto) ──
export async function POST(req: NextRequest) {
  const input = await reviewFromBuyer(req);
  if (input instanceof NextResponse) return input;
  const { uid, orderId, productId, rating, comment } = input;
  let name = sanitizeDisplayName(input.tokenName) || 'Cliente';

  try {
    // Confere se o usuário de fato comprou o produto e recebeu o pedido.
    const orderSnap = await getOrderSnap(orderId);
    if (!orderSnap.exists) {
      return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
    }
    const order = orderSnap.data()!;
    if (order.userId !== uid) {
      return NextResponse.json({ error: 'Este pedido não pertence a você' }, { status: 403 });
    }
    if (order.status !== 'delivered') {
      return NextResponse.json({ error: 'Só é possível avaliar produtos de pedidos já entregues' }, { status: 400 });
    }
    const items: Array<{ productId: string; productName?: string }> = order.items ?? [];
    const reviewed = items.find(it => it.productId === productId);
    if (!reviewed) {
      return NextResponse.json({ error: 'Este produto não faz parte deste pedido' }, { status: 400 });
    }

    // Um review por (pedido, produto), evita duplicar se o comprador levou
    // mais de uma unidade/variante do mesmo produto no mesmo pedido.
    const existing = await findReview(orderId, productId);
    if (!existing.empty) {
      return NextResponse.json({ error: 'Você já avaliou este produto neste pedido' }, { status: 409 });
    }

    // Nome real do comprador (o token pode não ter 'name' preenchido).
    if (name === 'Cliente') {
      const userSnap = await getUserSnap(uid);
      // Convidado: o nome que ele deu na compra.
      const fromOrder =
        typeof order.customerName === 'string' && order.customerName.trim() ? order.customerName : 'Cliente';
      name = (userSnap.data()?.name as string | undefined) ?? fromOrder;
    }

    // ID fixo por (pedido, produto) + create(): duas requisições ao mesmo
    // tempo (duplo clique, duas abas) não geram duas avaliações; a
    // checagem acima sozinha deixava passar e inflava a média.
    const now = new Date().toISOString();
    let reviewId: string;
    try {
      reviewId = await createReview(orderId, productId, {
        productId,
        orderId,
        userId: uid,
        userName: shortReviewerName(name),
        rating,
        comment,
        createdAt: now,
      });
    } catch (err) {
      if ((err as { code?: number }).code === 6) {
        return NextResponse.json({ error: 'Você já avaliou este produto neste pedido' }, { status: 409 });
      }
      throw err;
    }

    // Sem isso a página do produto (cache de 5 min) não mostrava a avaliação
    // nova pra quem acabou de avaliar e recarregou.
    refreshProductReviews(productId);
    await tellStaff('Nova avaliação', reviewed.productName, rating);

    return NextResponse.json({ id: publicReviewId(reviewId), userName: shortReviewerName(name) }, { status: 201 });
  } catch (err) {
    console.error('[reviews] falha ao criar avaliação:', err);
    return NextResponse.json({ error: 'Erro ao salvar avaliação' }, { status: 500 });
  }
}

// ── PUT /api/reviews, o cliente muda a própria avaliação ──────────────────
export async function PUT(req: NextRequest) {
  const input = await reviewFromBuyer(req);
  if (input instanceof NextResponse) return input;
  const { uid, orderId, productId, rating, comment } = input;

  const [review] = (await findReview(orderId, productId)).docs;
  // De outra pessoa responde igual a não existir.
  if (!review || review.data().userId !== uid) {
    return NextResponse.json({ error: 'Avaliação não encontrada' }, { status: 404 });
  }
  const before = review.data() as { rating: number; comment?: string };
  if (before.rating !== rating || (before.comment ?? '') !== comment) {
    await updateReview(review.id, { rating, comment, editedAt: new Date().toISOString() });
    refreshProductReviews(productId);
    const order = (await getOrderSnap(orderId)).data();
    const items: Array<{ productId: string; productName?: string }> = order?.items ?? [];
    await tellStaff('Avaliação mudada', items.find(i => i.productId === productId)?.productName, rating);
  }
  return NextResponse.json({ id: publicReviewId(review.id) });
}

function isValidDocId(id: string): boolean {
  return !id.includes('/') && id !== '.' && id !== '..' && !/^__.*__$/.test(id);
}

/**
 * Avisa a equipe no sino e no celular: sem isso, só via a avaliação quem
 * abrisse a tela. Sem o nome nem o texto do cliente, que ficariam no
 * histórico do sino depois de a avaliação ser apagada.
 */
async function tellStaff(title: string, productName: string | undefined, rating: number) {
  const stars = `${rating} ${rating === 1 ? 'estrela' : 'estrelas'}`;
  const about = productName ? `${productName}, ${stars}` : stars;
  const url = '/painel/avaliacoes';
  await Promise.allSettled([
    notifyInApp({ type: 'new_review', message: `${title}: ${about}`, url }),
    notifySeller({ title, body: about, url, data: { event: 'new_review' } }),
  ]);
}

/** Só a equipe, com id que existe: devolve a avaliação ou a resposta de erro. */
async function reviewForStaff(req: NextRequest) {
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'] });
  if (!auth.ok) return auth.response;

  const id = req.nextUrl.searchParams.get('id');
  if (!id || id.length > 300) return NextResponse.json({ error: 'id obrigatório' }, { status: 400 });
  // "/" vira caminho de subcoleção e "."/".."/"__x__" o Firestore recusa:
  // antes isso estourava 500 no .doc(). Nenhum id de avaliação tem isso.
  if (!isValidDocId(id)) return NextResponse.json({ error: 'id inválido' }, { status: 400 });

  const snap = await getReviewSnap(id);
  if (!snap.exists) return NextResponse.json({ error: 'Avaliação não encontrada' }, { status: 404 });
  return { id, productId: snap.data()?.productId as string | undefined };
}

/** A página do produto (em cache) mostra a mudança na próxima visita. */
function refreshProductReviews(productId: string | undefined) {
  if (!productId) return;
  try {
    revalidateTag(`avaliacoes-${productId}`, { expire: 0 });
  } catch {
    /* best-effort */
  }
}

// ── PATCH /api/reviews?id=xxx, resposta da loja (texto vazio apaga) ────────
export async function PATCH(req: NextRequest) {
  const review = await reviewForStaff(req);
  if (review instanceof NextResponse) return review;
  const body = await safeJson(req, 4096);
  if (!body.ok) return body.response;
  const parsed = reviewReplySchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json({ error: `A resposta pode ter até ${REPLY_MAX} letras.` }, { status: 400 });
  }
  const { text } = parsed.data;
  await setReviewReply(review.id, text ? { text, at: new Date().toISOString() } : null);
  refreshProductReviews(review.productId);
  return NextResponse.json({ ok: true });
}

// ── DELETE /api/reviews?id=xxx, moderação pela equipe ──────────────────────
// Antes não havia tela nem rota: avaliação ofensiva só saía pelo console
// do Firebase. Revalida a página do produto pra sumir na hora.
export async function DELETE(req: NextRequest) {
  const review = await reviewForStaff(req);
  if (review instanceof NextResponse) return review;
  await deleteReview(review.id);
  refreshProductReviews(review.productId);
  return NextResponse.json({ ok: true });
}
