import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { isDraftReadyToPublish, isSizeless, type CatalogDraftInput } from '@/lib/catalog/catalogDraft';
import type { SIZES } from '@/lib/catalog/productOptions';
import { catalogDraftDoc, newProductId, publishCatalogDraft } from '@/lib/catalog/repository.server';
import { revalidateProduct } from '@/lib/catalog/revalidateProduct';
import { sitePriceCents, siteRuleFrom } from '@/lib/catalog/sitePrice';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { verifyAuth, tooManyRequests } from '@/lib/platform/security';
import { getSettings } from '@/lib/settings/settings';

// Publica um rascunho como produto de verdade (mesma forma que a criação
// manual em /painel/produtos/novo): 1 produto com 1 variante. Se o
// vendedor quiser um produto com várias variantes (cores/tamanhos), essa
// junção continua sendo feita à mão no editor de produto por enquanto -
// a importação só evita redigitar o que já veio do WhatsApp.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'] });
  if (!auth.ok) return auth.response;

  const key = `catalog-drafts:publish:${auth.decoded.uid}`;
  if (!(await rateLimit(key, 200, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(key));
  }

  const { id } = await params;

  if (!isDocId(id)) return invalidDocId();
  const snap = await catalogDraftDoc(id).get();
  if (!snap.exists) return NextResponse.json({ error: 'Rascunho não encontrado' }, { status: 404 });

  const draft = snap.data() as CatalogDraftInput & { status: string };
  if (draft.status === 'published') {
    return NextResponse.json({ error: 'Este rascunho já foi publicado' }, { status: 409 });
  }

  const missing = isDraftReadyToPublish(draft);
  if (missing) return NextResponse.json({ error: missing }, { status: 400 });

  const size = (isSizeless(draft.category) ? 'unico' : draft.size) as (typeof SIZES)[number];
  // O rascunho traz o preço da loja física; o site cobra com o acréscimo.
  const priceCents = Math.round((draft.priceBRL ?? 0) * 100);
  const s = await getSettings();
  const sitePrice = sitePriceCents(priceCents, siteRuleFrom(s));

  const productId = newProductId();
  const variantId = 'v1';

  // Relê o rascunho dentro da transação: a checagem de "já publicado"
  // acima roda solta, e dois toques seguidos criavam dois produtos.
  try {
    await publishCatalogDraft({
      draftId: id,
      productId,
      variantId,
      product: {
        name: draft.name.trim(),
        description: draft.description?.trim() || draft.name.trim(),
        price: sitePrice,
        weightKg: draft.weightKg,
        ...(draft.pieceCount ? { pieceCount: draft.pieceCount } : {}),
        images: draft.images.map(img => img.url),
        category: draft.category,
        tags: [],
        variants: [
          {
            id: variantId,
            size,
            color: draft.colorHex || '',
            ...(draft.colorName ? { colorName: draft.colorName } : {}),
            fabric: draft.fabric || '',
          },
        ],
        active: true,
        sellerId: auth.decoded.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        importedFromDraftId: id,
      },
      storePrice: priceCents,
      inventory: {
        sku: `${productId}_${variantId}`,
        productId,
        variant: {
          id: variantId,
          size,
          color: draft.colorHex || '',
          ...(draft.colorName ? { colorName: draft.colorName } : {}),
          fabric: draft.fabric || '',
        },
        quantity: 0,
        reserved: 0,
        lowStockThreshold: 5,
        history: [],
        updatedAt: FieldValue.serverTimestamp(),
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'ALREADY_PUBLISHED') {
      return NextResponse.json({ error: 'Este rascunho já foi publicado' }, { status: 409 });
    }
    throw err;
  }

  // Sem isto o produto só aparecia na loja quando a página em cache vencia.
  revalidateProduct(productId);
  return NextResponse.json({ productId }, { status: 201 });
}
