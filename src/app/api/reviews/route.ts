import { revalidateTag } from 'next/cache';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { publicReviewId, shortReviewerName } from '@/lib/catalog/reviews';
import { adminDb } from '@/lib/firebase/admin';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireTrustedUser, getClientIp, safeJson, tooManyRequests, verifyAuth } from '@/lib/platform/security';
import { sanitizeDisplayName } from '@/lib/shared/html';

const schema = z.object({
  orderId: z.string().min(1).max(128),
  productId: z.string().min(1).max(128),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional().default(''),
});

// ── POST /api/reviews, cria avaliação (só compra entregue, 1x por pedido+produto) ──
export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const decoded = await requireTrustedUser(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;
  let name = sanitizeDisplayName(decoded.name as string | undefined) || 'Cliente';

  if (
    !(await rateLimit(`reviews:ip:${ip}`, 20, 60 * 60 * 1000)) ||
    !(await rateLimit(`reviews:uid:${uid}`, 10, 60 * 60 * 1000))
  ) {
    return tooManyRequests(rateLimitRetryAfter(`reviews:uid:${uid}`));
  }

  const body = await safeJson(req, 4096);
  if (!body.ok) return body.response;

  const parsed = schema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 });
  }
  const { orderId, productId, rating, comment } = parsed.data;

  try {
    // Confere se o usuário de fato comprou o produto e recebeu o pedido.
    const orderSnap = await adminDb.collection('orders').doc(orderId).get();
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
    const items: Array<{ productId: string }> = order.items ?? [];
    if (!items.some(it => it.productId === productId)) {
      return NextResponse.json({ error: 'Este produto não faz parte deste pedido' }, { status: 400 });
    }

    // Um review por (pedido, produto), evita duplicar se o comprador levou
    // mais de uma unidade/variante do mesmo produto no mesmo pedido.
    const existing = await adminDb
      .collection('reviews')
      .where('orderId', '==', orderId)
      .where('productId', '==', productId)
      .limit(1)
      .get();
    if (!existing.empty) {
      return NextResponse.json({ error: 'Você já avaliou este produto neste pedido' }, { status: 409 });
    }

    // Nome real do comprador (o token pode não ter 'name' preenchido).
    if (name === 'Cliente') {
      const userSnap = await adminDb.collection('users').doc(uid).get();
      // Convidado: o nome que ele deu na compra.
      const fromOrder =
        typeof order.customerName === 'string' && order.customerName.trim() ? order.customerName : 'Cliente';
      name = (userSnap.data()?.name as string | undefined) ?? fromOrder;
    }

    // ID fixo por (pedido, produto) + create(): duas requisições ao mesmo
    // tempo (duplo clique, duas abas) não geram duas avaliações; a
    // checagem acima sozinha deixava passar e inflava a média.
    const now = new Date().toISOString();
    const ref = adminDb.collection('reviews').doc(`${orderId}_${productId}`);
    try {
      await ref.create({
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
    try {
      revalidateTag(`avaliacoes-${productId}`, { expire: 0 });
    } catch {
      /* best-effort */
    }

    return NextResponse.json({ id: publicReviewId(ref.id), userName: shortReviewerName(name) }, { status: 201 });
  } catch (err) {
    console.error('[reviews] falha ao criar avaliação:', err);
    return NextResponse.json({ error: 'Erro ao salvar avaliação' }, { status: 500 });
  }
}

function isValidDocId(id: string): boolean {
  return !id.includes('/') && id !== '.' && id !== '..' && !/^__.*__$/.test(id);
}

// ── DELETE /api/reviews?id=xxx, moderação pela equipe ──────────────────────
// Antes não havia tela nem rota: avaliação ofensiva só saía pelo console
// do Firebase. Revalida a página do produto pra sumir na hora.
export async function DELETE(req: NextRequest) {
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'] });
  if (!auth.ok) return auth.response;

  const id = req.nextUrl.searchParams.get('id');
  if (!id || id.length > 300) return NextResponse.json({ error: 'id obrigatório' }, { status: 400 });
  // "/" vira caminho de subcoleção e "."/".."/"__x__" o Firestore recusa:
  // antes isso estourava 500 no .doc(). Nenhum id de avaliação tem isso.
  if (!isValidDocId(id)) return NextResponse.json({ error: 'id inválido' }, { status: 400 });

  const ref = adminDb.collection('reviews').doc(id);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: 'Avaliação não encontrada' }, { status: 404 });
  const productId = snap.data()?.productId as string | undefined;
  await ref.delete();
  if (productId) {
    try {
      revalidateTag(`avaliacoes-${productId}`, { expire: 0 });
    } catch {
      /* best-effort */
    }
  }
  return NextResponse.json({ ok: true });
}
