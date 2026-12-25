import { beforeEach, describe, expect, it, vi } from 'vitest';

import { paths, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
const { productInternalPath } = await import('@/lib/catalog/productInternal');
const {
  applyBulkProductUpdates,
  createCatalogDrafts,
  getProductPricing,
  listCatalogDrafts,
  newProductId,
  publishCatalogDraft,
} = await import('./repository.server');

describe('catalog/repository.server', () => {
  beforeEach(() => resetDb());

  it('rascunhos: cria um por item, com os campos vazios preenchidos', async () => {
    const ids = await createCatalogDrafts([{ name: 'Lençol' }, { priceBRL: 99 }], 'equipe1');
    expect(ids).toHaveLength(2);
    const first = read(`catalogDrafts/${ids[0]}`)!;
    expect(first).toMatchObject({ name: 'Lençol', status: 'draft', createdBy: 'equipe1', priceBRL: null, images: [] });
    expect(read(`catalogDrafts/${ids[1]}`)).toMatchObject({ name: '', priceBRL: 99 });
    expect((await listCatalogDrafts()).size).toBe(2);
  });

  it('publicar: produto, preço interno, estoque zerado e rascunho marcado', async () => {
    seed('catalogDrafts/r1', { status: 'draft' });
    const productId = newProductId();
    await publishCatalogDraft({
      draftId: 'r1',
      productId,
      variantId: 'v1',
      product: { name: 'Lençol', price: 12000 },
      storePrice: 10000,
      inventory: { sku: `${productId}_v1`, quantity: 0 },
    });
    expect(read(`products/${productId}`)).toMatchObject({ name: 'Lençol', price: 12000 });
    expect(read(productInternalPath(productId))).toMatchObject({ storePrice: 10000 });
    expect(read(`inventory/${productId}_v1`)).toMatchObject({ quantity: 0 });
    expect(read('catalogDrafts/r1')).toMatchObject({ status: 'published', publishedProductId: productId });
  });

  it('publicar de novo: recusa sem criar outro produto', async () => {
    seed('catalogDrafts/r1', { status: 'published' });
    await expect(
      publishCatalogDraft({
        draftId: 'r1',
        productId: 'p2',
        variantId: 'v1',
        product: {},
        storePrice: 1,
        inventory: {},
      }),
    ).rejects.toThrow('ALREADY_PUBLISHED');
    expect(paths('products/')).toEqual([]);
  });

  it('preço: produto, configurações e interno juntos', async () => {
    seed('products/p1', { price: 12000 });
    seed('settings/store', { sitePricePct: 10 });
    seed(productInternalPath('p1'), { storePrice: 10000 });
    const [prod, settings, internal] = await getProductPricing('p1');
    expect(prod.data()).toEqual({ price: 12000 });
    expect(settings.data()).toEqual({ sitePricePct: 10 });
    expect(internal.data()).toEqual({ storePrice: 10000 });
  });

  it('massa: preço da loja vai para o interno e sai do produto', async () => {
    seed('products/p1', { price: 100, storePrice: 90 });
    await applyBulkProductUpdates([{ id: 'p1', update: { price: 120, storePrice: 100 } }]);
    expect(read('products/p1')).not.toHaveProperty('storePrice');
    expect(read('products/p1')).toMatchObject({ price: 120 });
    expect(read(productInternalPath('p1'))).toMatchObject({ storePrice: 100 });
  });
});
