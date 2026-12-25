import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import type { BulkUpdate } from '@/lib/catalog/bulkProducts';
import type { CatalogDraftInput } from '@/lib/catalog/catalogDraft';
import { productInternalPath } from '@/lib/catalog/productInternal';
import { adminDb } from '@/lib/firebase/admin';
import { COLLECTIONS } from '@/lib/platform/collections';

/** Produto em products/{id}. */
export const productDoc = (productId: string) => adminDb.collection(COLLECTIONS.products).doc(productId);

export const getProductSnap = (productId: string) => productDoc(productId).get();

/** Vários produtos, um get por id (mesma ordem dos ids). */
export const getProductSnaps = (productIds: string[]) => Promise.all(productIds.map(id => productDoc(id).get()));

// ---------------------------------------------------------------------------
// rascunhos do catálogo (painel)

export const catalogDraftDoc = (id: string) => adminDb.collection(COLLECTIONS.catalogDrafts).doc(id);

/** Todos os rascunhos, do mais novo para o mais velho (até 500). */
export function listCatalogDrafts() {
  return adminDb.collection(COLLECTIONS.catalogDrafts).orderBy('createdAt', 'desc').limit(500).get();
}

/** Cria um rascunho por item num batch só; devolve os ids na ordem. */
export async function createCatalogDrafts(items: Array<Partial<CatalogDraftInput>>, uid: string): Promise<string[]> {
  const batch = adminDb.batch();
  const ids: string[] = [];
  for (const item of items) {
    const ref = adminDb.collection(COLLECTIONS.catalogDrafts).doc();
    ids.push(ref.id);
    batch.set(ref, {
      name: item.name ?? '',
      description: item.description ?? '',
      category: item.category ?? '',
      size: item.size ?? '',
      fabric: item.fabric ?? '',
      colorName: item.colorName ?? '',
      colorHex: item.colorHex ?? '',
      priceBRL: item.priceBRL ?? null,
      weightKg: item.weightKg ?? null,
      pieceCount: item.pieceCount ?? null,
      images: item.images ?? [],
      sourceRaw: item.sourceRaw ?? '',
      status: 'draft',
      createdBy: uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  await batch.commit();
  return ids;
}

export async function updateCatalogDraft(id: string, data: Record<string, unknown>) {
  await catalogDraftDoc(id).update({ ...data, updatedAt: FieldValue.serverTimestamp() });
}

export async function deleteCatalogDraft(id: string) {
  await catalogDraftDoc(id).delete();
}

/** Id novo de produto (o documento só é criado na publicação). */
export const newProductId = () => adminDb.collection(COLLECTIONS.products).doc().id;

/**
 * Publica o rascunho: cria o produto, o preço da loja física (só a equipe
 * lê) e o estoque zerado, e marca o rascunho. Relê o rascunho dentro da
 * transação: dois toques seguidos criavam dois produtos. Lança
 * Error('ALREADY_PUBLISHED').
 */
export async function publishCatalogDraft(params: {
  draftId: string;
  productId: string;
  variantId: string;
  product: Record<string, unknown>;
  storePrice: number;
  inventory: Record<string, unknown>;
}) {
  const { draftId, productId, variantId, product, storePrice, inventory } = params;
  const ref = catalogDraftDoc(draftId);
  const productRef = productDoc(productId);
  await adminDb.runTransaction(async tx => {
    const fresh = await tx.get(ref);
    if (fresh.data()?.status === 'published') throw new Error('ALREADY_PUBLISHED');
    tx.set(productRef, product);

    // Preço da loja física: só a equipe lê (lib/catalog/productInternal).
    tx.set(adminDb.doc(productInternalPath(productRef.id)), {
      storePrice,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const sku = `${productRef.id}_${variantId}`;
    tx.set(adminDb.collection(COLLECTIONS.inventory).doc(sku), inventory);

    tx.update(ref, {
      status: 'published',
      publishedProductId: productRef.id,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

/** Produto e preço interno da loja física (só a equipe lê), lidos juntos com as configurações. */
export function getProductPricing(productId: string) {
  return Promise.all([
    productDoc(productId).get(),
    adminDb.collection(COLLECTIONS.settings).doc('store').get(),
    adminDb.doc(productInternalPath(productId)).get(),
  ]);
}

// ---------------------------------------------------------------------------
// alteração em massa (painel)

/** Configurações, produtos e preços internos num getAll só: [settings, ...produtos, ...internos]. */
export function getProductsForBulk(ids: string[]) {
  return adminDb.getAll(
    adminDb.collection(COLLECTIONS.settings).doc('store'),
    ...ids.map(id => productDoc(id)),
    ...ids.map(id => adminDb.doc(productInternalPath(id))),
  );
}

/**
 * Grava a alteração de todos os produtos num batch (tudo ou nada). O preço
 * da loja vai para o interno e sai do produto, que é público.
 */
export async function applyBulkProductUpdates(plans: Array<{ id: string; update: BulkUpdate }>) {
  const batch = adminDb.batch();
  for (const p of plans) {
    const { storePrice, ...update } = p.update;
    batch.update(productDoc(p.id), {
      ...update,
      ...(storePrice !== undefined ? { storePrice: FieldValue.delete() } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (storePrice !== undefined) {
      batch.set(
        adminDb.doc(productInternalPath(p.id)),
        { storePrice, updatedAt: FieldValue.serverTimestamp() },
        { merge: true },
      );
    }
  }
  await batch.commit();
}
