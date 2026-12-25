import type { DecodedIdToken } from 'firebase-admin/auth';
import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * loadVerifiedCart: o carrinho vem do client SDK, então variação, preço,
 * nome e foto do pedido saem do catálogo, e só vende variação que ainda
 * existe no produto (o estoque de uma variação removida pode sobrar).
 */
const db = vi.hoisted(() => ({ docs: {} as Record<string, Record<string, unknown> | undefined> }));

vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: (col: string) => ({
      doc: (id: string) => ({
        get: async () => ({ id, exists: !!db.docs[`${col}/${id}`], data: () => db.docs[`${col}/${id}`] }),
      }),
    }),
  },
}));
vi.mock('@/lib/auth/guestGuard', () => ({ guestUnitsBlock: () => null }));
vi.mock('@/lib/shipping/shippingLedger', () => ({ getShippingLedgerBalanceCents: async () => 0 }));
vi.mock('@/lib/inventory/revalidarEstoque', () => ({ revalidarEstoque: () => {} }));

const { loadVerifiedCart } = await import('./placeOrder');

const settings = { defaultItemWeightKg: 1 } as Parameters<typeof loadVerifiedCart>[2];
const decoded = { uid: 'u' } as DecodedIdToken;
const queenSize = { id: 'v1', size: 'casal', color: '#fff', colorName: 'Branco', fabric: 'percal' };
const beddingSet = {
  name: 'Jogo Casal',
  price: 20000,
  active: true,
  category: 'Jogos de cama',
  fronhaCount: 2,
  images: ['https://img/jogo.jpg'],
  variants: [queenSize],
};
const pillowcase = {
  name: 'Par de Fronhas Verde',
  price: 5000,
  active: true,
  category: 'Fronhas',
  images: ['https://img/fronha.jpg'],
  variants: [{ id: 'f1', size: 'unico', color: '#0f0', colorName: 'Verde', fabric: 'percal' }],
};
const cartWith = (items: unknown[]) => {
  db.docs['carts/u'] = { items };
};
const load = () => loadVerifiedCart('u', decoded, settings);

describe('loadVerifiedCart', () => {
  beforeEach(() => {
    db.docs = { 'products/jogo': structuredClone(beddingSet), 'products/fronha': structuredClone(pillowcase) };
  });

  it('variação removida do produto não é vendida, mesmo com o estoque dela ainda lá', async () => {
    db.docs['inventory/jogo_v2'] = { quantity: 5, reserved: 0 };
    cartWith([{ productId: 'jogo', sku: 'jogo_v2', quantity: 1 }]);
    const res = await load();
    expect(res).toBeInstanceOf(NextResponse);
    expect((res as NextResponse).status).toBe(409);
    expect((await (res as NextResponse).json()).error).toContain('nesta opção não está mais disponível');
  });

  it('variação, preço, nome e foto do pedido vêm do catálogo, não do carrinho', async () => {
    cartWith([
      {
        productId: 'jogo',
        sku: 'jogo_v1',
        quantity: 2,
        unitPrice: 1,
        productName: 'X',
        image: 'https://outro/site.png',
        variant: { id: 'v1', size: 'king', fabric: 'seda', color: '#000' },
        extra: 'lixo',
      },
    ]);
    const res = await load();
    if (res instanceof NextResponse) throw new Error(`recusou: ${res.status}`);
    expect(res.verifiedItems).toEqual([
      {
        productId: 'jogo',
        sku: 'jogo_v1',
        quantity: 2,
        unitPrice: 20000,
        productName: 'Jogo Casal',
        variant: queenSize,
        image: 'https://img/jogo.jpg',
      },
    ]);
    expect(res.productsCents).toBe(40000);
  });

  it('produto desativado não entra no pedido', async () => {
    db.docs['products/jogo']!.active = false;
    cartWith([{ productId: 'jogo', sku: 'jogo_v1', quantity: 1 }]);
    const res = await load();
    expect((res as NextResponse).status).toBe(409);
  });

  it('fronha trocada válida: nota, pares e foto gerados no servidor', async () => {
    cartWith([
      {
        productId: 'jogo',
        sku: 'jogo_v1',
        quantity: 1,
        swapSku: 'fronha_f1',
        swapQtyPerUnit: 9,
        note: 'qualquer',
        swapImage: 'https://outro/x.png',
      },
    ]);
    const res = await load();
    if (res instanceof NextResponse) throw new Error(`recusou: ${res.status}`);
    expect(res.verifiedItems[0]).toMatchObject({
      swapSku: 'fronha_f1',
      swapQtyPerUnit: 1,
      note: 'Fronha trocada: Fronhas Verde',
      swapImage: 'https://img/fronha.jpg',
    });
    expect(res.sanitizedItems[0]).toMatchObject({ swapSku: 'fronha_f1', swapQtyPerUnit: 1 });
  });

  it('fronha trocada com variação removida: a troca cai e o estoque dela não é reservado', async () => {
    cartWith([
      {
        productId: 'jogo',
        sku: 'jogo_v1',
        quantity: 1,
        swapSku: 'fronha_f9',
        swapQtyPerUnit: 1,
        note: 'Fronha trocada: Fronhas Verde',
      },
    ]);
    const res = await load();
    if (res instanceof NextResponse) throw new Error(`recusou: ${res.status}`);
    expect(res.sanitizedItems[0]).toEqual({ productId: 'jogo', sku: 'jogo_v1', quantity: 1 });
    expect(res.verifiedItems[0].note).toBeUndefined();
  });
});
