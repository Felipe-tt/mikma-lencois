import { describe, it, expect, vi, beforeEach } from 'vitest';

type Doc = { id: string; data: Record<string, unknown>; version: number };
const db = vi.hoisted(() => ({ products: [] as Doc[], carts: [] as Doc[], cartPages: 0, changedBetween: new Set<string>() }));

vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock('@/lib/sitePrice', () => ({ siteRuleFrom: () => ({}), sitePriceCents: (store: number) => store + 100 }));
vi.mock('firebase-admin/firestore', () => ({
  FieldValue: { serverTimestamp: () => 'ts' },
  FieldPath: { documentId: () => '__id__' },
}));

function snap(col: 'products' | 'carts', d: Doc) {
  return {
    id: d.id,
    data: () => d.data,
    updateTime: d.version,
    ref: {
      update: async (patch: Record<string, unknown>, pre?: { lastUpdateTime: number }) => {
        if (col === 'carts' && db.changedBetween.has(d.id)) d.version++;
        if (pre && pre.lastUpdateTime !== d.version) throw new Error('FAILED_PRECONDITION');
        Object.assign(d.data, patch); d.version++;
      },
    },
  };
}

vi.mock('@/lib/firebase/admin', () => {
  const cartsQuery = (after: string | null, n = Infinity) => ({
    startAfter: (s: { id: string }) => cartsQuery(s.id, n),
    limit: (k: number) => cartsQuery(after, k),
    get: async () => {
      db.cartPages++;
      const docs = db.carts.filter(c => after === null || c.id > after).slice(0, n).map(c => snap('carts', c));
      return { docs, size: docs.length };
    },
  });
  return {
    adminDb: {
      batch: () => {
        const ops: Array<() => void> = [];
        return { update: (ref: { update: (p: unknown) => void }, p: unknown) => ops.push(() => ref.update(p)), commit: async () => { ops.forEach(o => o()); } };
      },
      collection: (name: string) => {
        if (name === 'settings') return { doc: () => ({ get: async () => ({ data: () => ({}) }) }) };
        if (name === 'products') return { get: async () => ({ docs: db.products.map(p => snap('products', p)) }) };
        return { orderBy: () => cartsQuery(null) };
      },
    },
  };
});

import { repriceSite } from './repriceSite';

const cart = (id: string, productId: string, unitPrice: number): Doc => ({ id, data: { items: [{ productId, unitPrice }] }, version: 1 });

describe('repriceSite: carrinhos', () => {
  beforeEach(() => {
    db.products = [{ id: 'p1', data: { price: 1000, storePrice: 1000 }, version: 1 }];
    db.carts = [];
    db.cartPages = 0;
    db.changedBetween.clear();
  });

  it('lê os carrinhos em páginas e atualiza todos', async () => {
    db.carts = Array.from({ length: 1201 }, (_, i) => cart(`c${String(i).padStart(5, '0')}`, 'p1', 1000));
    const out = await repriceSite();
    expect(out).toEqual({ products: 1, carts: 1201 });
    expect(db.cartPages).toBe(3);
    expect(db.carts.every(c => (c.data.items as { unitPrice: number }[])[0].unitPrice === 1100)).toBe(true);
  });

  it('não sobrescreve carrinho que mudou depois da leitura', async () => {
    db.carts = [cart('a', 'p1', 1000), cart('b', 'p1', 1000)];
    db.changedBetween.add('b');
    const out = await repriceSite();
    expect(out.carts).toBe(1);
    expect((db.carts[1].data.items as { unitPrice: number }[])[0].unitPrice).toBe(1000);
  });

  it('preço igual não mexe em carrinho', async () => {
    db.products = [{ id: 'p1', data: { price: 1100, storePrice: 1000 }, version: 1 }];
    db.carts = [cart('a', 'p1', 1000)];
    expect(await repriceSite()).toEqual({ products: 0, carts: 0 });
    expect(db.cartPages).toBe(0);
  });
});
