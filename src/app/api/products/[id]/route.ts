import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { productInternalPath } from '@/lib/catalog/productInternal';
import { revalidateProduct } from '@/lib/catalog/revalidateProduct';
import { adminDb, adminStorage } from '@/lib/firebase/admin';
import { isDocId } from '@/lib/platform/docId';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import {
  requireStaff,
  safeJson,
  tooManyRequests,
  productImageUrlSchema,
  productImagePath,
} from '@/lib/platform/security';
import { publicProduct } from '@/lib/utils/serialize';

// ID de documento simples: barra ou ".." viraria outro caminho no Firestore.
const VALID_ID = /^[A-Za-z0-9_-]{1,128}$/;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isDocId(id)) return NextResponse.json({ error: 'Produto não encontrado' }, { status: 404 });
  if (!VALID_ID.test(id)) return NextResponse.json({ error: 'Não encontrado' }, { status: 404 });
  const snap = await adminDb.collection('products').doc(id).get();
  if (!snap.exists) return NextResponse.json({ error: 'Não encontrado' }, { status: 404 });
  const data = snap.data()!;
  // Produto inativo/rascunho não é público, só quem tem o link do painel (autenticado) pode ver.
  if (data.active !== true) {
    if ((await requireStaff(req)) instanceof NextResponse) {
      return NextResponse.json({ error: 'Não encontrado' }, { status: 404 });
    }
  }
  // Sem o preço da loja física (só a equipe vê, por /api/painel/preco/[id]).
  return NextResponse.json(publicProduct({ id: snap.id, ...data }));
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const seller = await requireStaff(req);
  if (seller instanceof NextResponse) return seller;

  const key = `products:update:${seller.uid}`;
  if (!(await rateLimit(key, 60, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(key));
  }

  const { id } = await params;
  if (!isDocId(id)) return NextResponse.json({ error: 'Produto não encontrado' }, { status: 404 });
  if (!VALID_ID.test(id)) return NextResponse.json({ error: 'Não encontrado' }, { status: 404 });
  const body = await safeJson(req, 32768);
  if (!body.ok) return body.response;

  const allowed = z
    .object({
      name: z.string().min(2).max(200).optional(),
      description: z.string().min(10).max(5000).optional(),
      price: z.number().int().positive().max(100_000_00).optional(),
      images: z.array(productImageUrlSchema).max(20).optional(),
      category: z.string().max(100).optional(),
      tags: z.array(z.string().max(50)).max(20).optional(),
      active: z.boolean().optional(),
    })
    .safeParse(body.data);

  if (!allowed.success) return NextResponse.json({ error: allowed.error.flatten() }, { status: 400 });

  await adminDb
    .collection('products')
    .doc(id)
    .update({
      ...allowed.data,
      updatedAt: FieldValue.serverTimestamp(),
    });
  revalidateProduct(id);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const seller = await requireStaff(req);
  if (seller instanceof NextResponse) return seller;

  const key = `products:delete:${seller.uid}`;
  if (!(await rateLimit(key, 20, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(key));
  }

  const { id } = await params;
  if (!isDocId(id)) return NextResponse.json({ error: 'Produto não encontrado' }, { status: 404 });
  if (!VALID_ID.test(id)) return NextResponse.json({ error: 'Não encontrado' }, { status: 404 });

  const productRef = adminDb.collection('products').doc(id);
  const snap = await productRef.get();
  if (!snap.exists) return NextResponse.json({ error: 'Produto não encontrado' }, { status: 404 });

  const productData = snap.data();

  // Com pedido aguardando pagamento, apagar o estoque fazia a confirmação
  // desse pedido falhar. Pede pra desativar o produto em vez de excluir.
  const invSnap = await adminDb.collection('inventory').where('productId', '==', id).get();
  if (invSnap.docs.some(d => ((d.data().reserved as number | undefined) ?? 0) > 0)) {
    return NextResponse.json(
      {
        error:
          'Este produto tem pedidos aguardando pagamento. Desative-o agora e exclua depois que eles forem pagos ou expirarem.',
      },
      { status: 409 },
    );
  }

  // Apaga imagens do Storage (evita arquivos órfãos acumulando custo). Só as
  // fotos da pasta products/ do bucket da loja: o painel grava `images`
  // direto no Firestore, e uma URL montada apontando para outro arquivo
  // (nota fiscal, anexo de cliente) fazia o Admin SDK apagá-lo aqui.
  const rawImages: unknown = productData?.images;
  const images: unknown[] = Array.isArray(rawImages) ? rawImages : [];
  await Promise.allSettled(
    images.map(url => {
      const storagePath = productImagePath(url);
      if (!storagePath) return Promise.resolve();
      return adminStorage.bucket().file(storagePath).delete({ ignoreNotFound: true });
    }),
  );

  // Apaga o estoque vinculado a este produto (cada variante é um doc em inventory)
  const batch = adminDb.batch();
  invSnap.docs.forEach(d => batch.delete(d.ref));
  batch.delete(productRef);
  // O interno (preço da loja física) é subcoleção: não sai junto sozinho.
  batch.delete(adminDb.doc(productInternalPath(id)));
  await batch.commit();
  revalidateProduct(id);

  return NextResponse.json({ ok: true });
}
