import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, paths, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
const releaseCouponUse = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/orders/couponUsage', () => ({ releaseCouponUse }));
const uberCancelDelivery = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/shipping/uberDirect', () => ({ uberCancelDelivery }));
const recomputeShippingLedger = vi.fn(async () => {});
vi.mock('@/lib/shipping/shippingLedger', () => ({ recomputeShippingLedger }));
const releaseOrderPieces = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/inventory/pieces.server', () => ({ releaseOrderPieces }));
vi.mock('@/lib/inventory/revalidateStock', () => ({ revalidateOrderStock: vi.fn() }));
const cancelPrePosting = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/shipping/correiosPrePosting', () => ({ cancelPrePosting }));
const { POST } = await import('./route');

const ID = 'ord_00000000abcd1234';
const CODE = 'ABCD1234';
const del = (token: string | null = 'admin', orderId = ID) =>
  POST(apiReq(`/api/orders/${orderId}/admin-delete`, { token }), { params: Promise.resolve({ orderId }) });
const inv = () => read('inventory/lencol1_casal') as { quantity: number; reserved: number; history: unknown[] };

const items = [{ sku: 'lencol1_casal', productId: 'lencol1', quantity: 2 }];
const sale = { type: 'out', quantity: 2, order: CODE, source: 'online_sale' };
const manual = { type: 'in', quantity: 5, source: 'manual' };

describe('POST /api/orders/[orderId]/admin-delete', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    seed(`orders/${ID}`, {
      userId: 'cliente1',
      status: 'paid',
      items,
      couponCode: 'BEMVINDO',
      payment: { paidAt: 'p' },
    });
    seed('inventory/lencol1_casal', { quantity: 8, reserved: 0, history: [manual, sale] });
  });

  it('sem login: 401', async () => {
    expect((await del(null)).status).toBe(401);
    expect(read(`orders/${ID}`)).toBeDefined();
  });

  it('vendedor não apaga pedido: 403', async () => {
    expect((await del('vendedor')).status).toBe(403);
    expect(read(`orders/${ID}`)).toBeDefined();
  });

  it('admin sem a segunda etapa: 403', async () => {
    expect((await del('vendedor-sem-2fa')).status).toBe(403);
  });

  it('pedido que não existe: 404', async () => {
    expect((await del('admin', 'ord_0000000000000000')).status).toBe(404);
  });

  it('pago: apaga, desfaz a venda no estoque e no histórico, devolve o cupom', async () => {
    seed(`orders/${ID}/interno/custos`, { timeline: [] });
    seed('notifications/seller/items/n1', { orderId: ID });
    seed('notifications/seller/items/n2', { orderId: 'outro' });
    seed('returns/r1', { orderId: ID });
    seed('returns/r1/interno/custos', { coletaDeliveryId: 'c1', coletaFeeCents: 1200 });
    expect((await del()).status).toBe(200);
    expect(read(`orders/${ID}`)).toBeUndefined();
    expect(read(`orders/${ID}/interno/custos`)).toBeUndefined();
    expect(inv().quantity).toBe(10);
    expect(inv().history).toEqual([manual]);
    expect(releaseCouponUse).toHaveBeenCalledWith('BEMVINDO', 'cliente1');
    expect(releaseOrderPieces).toHaveBeenCalledWith(ID);
    expect(paths('notifications/seller/items/')).toEqual(['notifications/seller/items/n2']);
    expect(read('returns/r1')).toBeUndefined();
    expect(read('returns/r1/interno/custos')).toBeUndefined();
    expect(recomputeShippingLedger).toHaveBeenCalledTimes(1);
  });

  it('entregue: a saída continua no estoque e no histórico', async () => {
    seed(`orders/${ID}`, { userId: 'cliente1', status: 'delivered', items, payment: { paidAt: 'p' } });
    expect((await del()).status).toBe(200);
    expect(inv()).toMatchObject({ quantity: 8, history: [manual, sale] });
    expect(releaseOrderPieces).not.toHaveBeenCalled();
  });

  it('esperando pagamento: 409 e nada muda, porque o cliente ainda pode pagar', async () => {
    seed(`orders/${ID}`, { userId: 'cliente1', status: 'pending_payment', items, couponCode: 'BEMVINDO' });
    seed('inventory/lencol1_casal', { quantity: 10, reserved: 2, history: [manual] });
    expect((await del()).status).toBe(409);
    expect(read(`orders/${ID}`)).toBeDefined();
    expect(inv()).toMatchObject({ quantity: 10, reserved: 2 });
    expect(releaseCouponUse).not.toHaveBeenCalled();
  });

  it('etiqueta dos Correios gerada: cancela, e avisa se os Correios recusarem', async () => {
    const order = { ...read(`orders/${ID}`), status: 'preparing', delivery: { prePostagem: { id: 'pre_1' } } };
    seed(`orders/${ID}`, order);
    expect((await (await del()).json()).prePostagemCancelFailed).toBeUndefined();
    expect(cancelPrePosting).toHaveBeenCalledWith('pre_1');
    seed(`orders/${ID}`, order);
    cancelPrePosting.mockRejectedValueOnce(new Error('fora do ar'));
    expect((await (await del()).json()).prePostagemCancelFailed).toBe(true);
  });

  it('cancelado sem pagamento: o cupom já foi devolvido, não devolve de novo', async () => {
    seed(`orders/${ID}`, { userId: 'cliente1', status: 'cancelled', items, couponCode: 'BEMVINDO' });
    seed('inventory/lencol1_casal', { quantity: 10, reserved: 0, history: [manual] });
    expect((await del()).status).toBe(200);
    expect(releaseCouponUse).toHaveBeenCalledWith(undefined, 'cliente1');
    expect(inv().quantity).toBe(10);
  });

  it('cancelado depois de pago: a venda e a volta se anulam', async () => {
    const back = { type: 'in', quantity: 2, order: CODE, source: 'order_cancel' };
    seed(`orders/${ID}`, { userId: 'cliente1', status: 'cancelled', items, payment: { paidAt: 'p' } });
    seed('inventory/lencol1_casal', { quantity: 10, reserved: 0, history: [manual, sale, back] });
    expect((await del()).status).toBe(200);
    expect(inv()).toMatchObject({ quantity: 10, history: [manual] });
  });

  it('motoboy sendo chamado agora: 409 e o pedido fica', async () => {
    seed(`orders/${ID}`, { userId: 'cliente1', status: 'preparing', items, delivery: { dispatchLockAt: Date.now() } });
    expect((await del()).status).toBe(409);
    expect(read(`orders/${ID}`)).toBeDefined();
  });

  it('corrida da Uber em andamento: cancela a corrida', async () => {
    seed(`orders/${ID}`, {
      userId: 'cliente1',
      status: 'shipped',
      items,
      delivery: { uberDirectDeliveryId: 'del_1', uberSandbox: true },
    });
    expect((await del()).status).toBe(200);
    expect(uberCancelDelivery).toHaveBeenCalledWith('del_1', 'other', 'Pedido removido pela loja', true);
  });
});
