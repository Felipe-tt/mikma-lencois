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

describe('catalog/repository.server: produtos, avaliações e estoque', () => {
  beforeEach(() => resetDb());

  it('produto novo nasce com estoque zerado por variação; excluir leva tudo', async () => {
    const m = await import('./repository.server');
    const id = await m.createProductWithInventory(
      { name: 'Lençol', variants: [{ id: 'casal' }, { id: 'king' }] },
      's1',
    );
    expect(read(`products/${id}`)).toMatchObject({ name: 'Lençol', sellerId: 's1' });
    expect(read(`inventory/${id}_casal`)).toMatchObject({ quantity: 0, reserved: 0, lowStockThreshold: 5 });
    seed(productInternalPath(id), { storePrice: 1 });
    const inv = await m.listProductInventory(id);
    expect(inv.size).toBe(2);
    await m.deleteProductWithInventory(id, inv);
    expect(paths('products/')).toEqual([]);
    expect(paths('inventory/')).toEqual([]);
  });

  it('avaliação: uma por pedido e produto', async () => {
    const m = await import('./repository.server');
    const rid = await m.createReview('o1', 'p1', { orderId: 'o1', productId: 'p1', rating: 5 });
    expect(rid).toBe('o1_p1');
    await expect(m.createReview('o1', 'p1', { rating: 1 })).rejects.toBeTruthy();
    expect((await m.findReview('o1', 'p1')).size).toBe(1);
    await m.deleteReview(rid);
    expect((await m.getReviewSnap(rid)).exists).toBe(false);
  });

  it('estoque do carrinho e avise-me', async () => {
    const m = await import('./repository.server');
    seed('inventory/a', { quantity: 3, reserved: 1 });
    const [a, b] = await m.getStockLevels(['a', 'b']);
    expect(a.data()).toMatchObject({ quantity: 3, reserved: 1 });
    expect(b.exists).toBe(false);
    await m.saveRestockRequest('r1', { email: 'a@b.com' });
    expect(read('restockRequests/r1')).toEqual({ email: 'a@b.com' });
  });
});
