import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
const liberarPecasDoPedido = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/pecas.server', () => ({ liberarPecasDoPedido }));
const { POST } = await import('./route');

const restock = (token: string | null = 'vendedor') =>
  POST(apiReq('/api/painel/pedidos/pedido1/repor-estoque', { token }), {
    params: Promise.resolve({ orderId: 'pedido1' }),
  });

const items = [
  { sku: 'lencol1_casal', productId: 'lencol1', quantity: 2, swapSku: 'fronha1_branca', swapQtyPerUnit: 1 },
  { sku: 'sumiu_x', productId: 'sumiu', quantity: 1 },
];

describe('POST /api/painel/pedidos/[orderId]/repor-estoque', () => {
  beforeEach(() => {
    resetDb();
    liberarPecasDoPedido.mockClear();
    seed('orders/pedido1', { status: 'cancelled', restockPending: true, items });
    seed('inventory/lencol1_casal', { quantity: 3 });
    seed('inventory/fronha1_branca', { quantity: 0 });
  });

  it('sem login: 401', async () => {
    expect((await restock(null)).status).toBe(401);
    expect(read('inventory/lencol1_casal')?.quantity).toBe(3);
  });

  it('cliente não mexe no estoque: 403', async () => {
    expect((await restock('cliente')).status).toBe(403);
    expect(read('inventory/lencol1_casal')?.quantity).toBe(3);
  });

  it('equipe sem a segunda etapa: 403', async () => {
    expect((await restock('vendedor-sem-2fa')).status).toBe(403);
  });

  it('pedido inexistente: 404', async () => {
    resetDb();
    expect((await restock()).status).toBe(404);
  });

  it('devolve as peças (com a fronha trocada) e registra no histórico', async () => {
    const res = await restock();
    expect(res.status).toBe(200);
    expect(read('inventory/lencol1_casal')?.quantity).toBe(5);
    expect(read('inventory/fronha1_branca')?.quantity).toBe(2);
    expect(read('inventory/sumiu_x')).toBeUndefined();
    expect(read('inventory/lencol1_casal')?.history).toEqual([
      expect.objectContaining({ type: 'in', quantity: 2, source: 'order_cancel' }),
    ]);
    expect(read('orders/pedido1')).toMatchObject({ restockPending: false });
    expect(liberarPecasDoPedido).toHaveBeenCalledWith('pedido1');
  });

  it('segundo clique não soma em dobro: 409', async () => {
    expect((await restock()).status).toBe(200);
    expect((await restock()).status).toBe(409);
    expect(read('inventory/lencol1_casal')?.quantity).toBe(5);
  });

  it('pedido não cancelado não repõe: 409', async () => {
    seed('orders/pedido1', { status: 'shipped', restockPending: true, items });
    expect((await restock()).status).toBe(409);
    expect(read('inventory/lencol1_casal')?.quantity).toBe(3);
  });
});
