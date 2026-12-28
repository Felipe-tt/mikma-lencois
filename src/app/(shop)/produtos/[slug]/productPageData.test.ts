import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const tags = vi.hoisted(() => [] as string[]);
vi.mock('next/cache', () => ({ cacheLife: () => {}, cacheTag: (...t: string[]) => tags.push(...t) }));
vi.mock('firebase-admin/firestore', async () => ({
  ...(await import('@/test/fakeFirestore')).firestoreModule,
  AggregateField: { count: () => ({}), average: () => ({}) },
}));
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);

const { resetDb, seed } = await import('@/test/fakeFirestore');
const { getProductPage } = await import('./productPageData');

function product(id: string, category: string, extra: Record<string, unknown> = {}) {
  seed(`products/${id}`, {
    name: `Produto ${id}`,
    category,
    price: 10000,
    active: true,
    images: [],
    variants: [{ id: 'v1', size: 'casal' }],
    createdAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  });
}

describe('getProductPage', () => {
  beforeEach(() => {
    resetDb();
    tags.length = 0;
  });

  it('relacionados da mesma categoria na ordem do id, sem o próprio produto', async () => {
    for (const id of ['d', 'b', 'a', 'e', 'c']) product(id, 'Lençóis');
    product('z', 'Fronhas');
    const page = await getProductPage('c');
    expect(page?.related.map(p => p.id)).toEqual(['a', 'b', 'd', 'e']);
    // Não é Jogo de cama: sem troca de fronha.
    expect(page?.fronhaOptions).toEqual([]);
  });

  it('categoria com poucos produtos completa com o resto da loja', async () => {
    product('k', 'Lençóis');
    product('x', 'Lençóis');
    for (const id of ['f2', 'f1']) product(id, 'Fronhas');
    product('inativo', 'Fronhas', { active: false });
    const page = await getProductPage('k');
    expect(page?.related.map(p => p.id)).toEqual(['x', 'f1', 'f2']);
  });

  it('Jogo de cama lista as fronhas ativas com o estoque e as tags delas', async () => {
    product('j', 'Jogos de cama');
    for (const id of ['f2', 'f1']) product(id, 'Fronhas');
    product('f0', 'Fronhas', { active: false });
    seed('inventory/f1_v1', { productId: 'f1', variant: { id: 'v1' }, quantity: 3, reserved: 0 });
    seed('inventory/j_v1', { productId: 'j', variant: { id: 'v1' }, quantity: 5, reserved: 1 });
    const page = await getProductPage('j');
    expect(page?.fronhaOptions.map(p => p.id)).toEqual(['f1', 'f2']);
    expect(page?.fronhaInventory.map(i => i.sku)).toEqual(['f1_v1']);
    expect(page?.inventory.map(i => i.sku)).toEqual(['j_v1']);
    // Venda de uma fronha limpa a página do jogo.
    expect(tags).toEqual(expect.arrayContaining(['produto-j', 'produto-f1', 'produto-f2']));
  });

  it('produto inativo ou inexistente não tem página', async () => {
    product('off', 'Lençóis', { active: false });
    expect(await getProductPage('off')).toBeNull();
    expect(await getProductPage('nao-existe')).toBeNull();
  });
});
