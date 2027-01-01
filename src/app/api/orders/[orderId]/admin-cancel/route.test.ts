import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
const handleNfeOnOrderCancel = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/nfe/service', () => ({ handleNfeOnOrderCancel }));
const recordShippingCollected = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/shipping/shippingLedger', () => ({ recordShippingCollected }));
const releaseCouponUse = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/orders/couponUsage', () => ({ releaseCouponUse }));
const uberCancelDelivery = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/shipping/uberDirect', () => ({ uberCancelDelivery }));
const cancelPrePosting = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/shipping/correiosPrePosting', () => ({ cancelPrePosting }));
const notifyOrderCancelled = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/email/cancelledEmail', () => ({ notifyOrderCancelled }));
vi.mock('@/lib/payments/abacatepayApi', () => ({ archiveOrderProduct: vi.fn(async () => {}) }));
const releaseOrderPieces = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/inventory/pieces.server', () => ({ releaseOrderPieces }));
vi.mock('@/lib/inventory/revalidateStock', () => ({ revalidateOrderStock: vi.fn() }));
const { POST } = await import('./route');

const cancel = (body: unknown = {}, token: string | null = 'vendedor') =>
  POST(apiReq('/api/orders/pedido1/admin-cancel', { token, body }), {
    params: Promise.resolve({ orderId: 'pedido1' }),
  });
const order = () => read('orders/pedido1') as Record<string, unknown>;
const inv = () => read('inventory/lencol1_casal') as { quantity: number; reserved: number };

const items = [{ sku: 'lencol1_casal', productId: 'lencol1', quantity: 2 }];
const paid = {
  userId: 'cliente1',
  items,
  totalCents: 25990,
  shippingCents: 1500,
  couponCode: 'BEMVINDO',
  payment: { method: 'pix', txId: 'pix_1', paidAt: 'p' },
};

describe('POST /api/orders/[orderId]/admin-cancel', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    seed('orders/pedido1', { ...paid, status: 'paid' });
    seed('inventory/lencol1_casal', { quantity: 10, reserved: 3 });
  });

  it('sem login: 401', async () => {
    expect((await cancel({}, null)).status).toBe(401);
    expect(order().status).toBe('paid');
  });

  it('cliente não cancela pelo painel: 403', async () => {
    expect((await cancel({}, 'cliente')).status).toBe(403);
    expect(order().status).toBe('paid');
  });

  it('motivo longo demais: 400', async () => {
    expect((await cancel({ reason: 'x'.repeat(501) })).status).toBe(400);
    expect(order().status).toBe('paid');
  });

  it('pedido que não existe: 404', async () => {
    const res = await POST(apiReq('/api/orders/x/admin-cancel', { token: 'vendedor', body: {} }), {
      params: Promise.resolve({ orderId: 'x' }),
    });
    expect(res.status).toBe(404);
  });

  it('pago: cancela, devolve o estoque, marca estorno pendente e tira o frete da caixa', async () => {
    const res = await cancel({ reason: 'Sem tecido' });
    expect(res.status).toBe(200);
    expect(order()).toMatchObject({ status: 'cancelled', payment: { refundStatus: 'pending' } });
    expect(inv()).toMatchObject({ quantity: 12, reserved: 3 });
    expect(recordShippingCollected).toHaveBeenCalledWith(-1500);
    // Pago: o cupom fica usado (o estorno é integral, mas o uso não volta).
    expect(releaseCouponUse).toHaveBeenCalledWith(undefined, 'cliente1');
    expect(releaseOrderPieces).toHaveBeenCalledWith('pedido1');
    expect(notifyOrderCancelled.mock.calls[0][2]).toMatchObject({ refund: true, reason: 'Sem tecido' });
    expect(handleNfeOnOrderCancel).toHaveBeenCalledTimes(1);
  });

  it('troca sem diferença a pagar (R$ 0,00): não deixa estorno pendente', async () => {
    seed('orders/pedido1', { ...order(), totalCents: 0 });
    expect((await cancel({ reason: 'Troca encerrada' })).status).toBe(200);
    expect(order()).toMatchObject({ status: 'cancelled' });
    expect((order() as { payment?: { refundStatus?: string } }).payment?.refundStatus).toBeUndefined();
  });

  it('troca sem diferença com as peças antigas já na loja: o valor do pedido anterior fica a devolver', async () => {
    seed('orders/pedido1', {
      ...order(),
      totalCents: 0,
      troca: { aguardandoPecas: false, creditoPagoCents: 18990 },
    });
    expect((await cancel({ reason: 'Sem tecido' })).status).toBe(200);
    expect(order()).toMatchObject({ status: 'cancelled', payment: { refundStatus: 'pending' } });
  });

  it('dinheiro já devolvido: continua devolvido, e o e-mail não promete outro estorno', async () => {
    seed('orders/pedido1', { ...paid, status: 'preparing', payment: { ...paid.payment, refundStatus: 'done' } });
    expect((await cancel()).status).toBe(200);
    expect(order()).toMatchObject({ status: 'cancelled', payment: { refundStatus: 'done' } });
    expect(notifyOrderCancelled.mock.calls[0][2]).toMatchObject({ refund: true, refunded: true });
  });

  it('pagou com o PIX vencido: o e-mail fala do dinheiro', async () => {
    seed('orders/pedido1', {
      ...paid,
      status: 'payment_expired',
      payment: { method: 'pix', txId: 'pix_1', lateCaptureTxId: 'pix_1' },
    });
    expect((await cancel()).status).toBe(200);
    expect(notifyOrderCancelled.mock.calls[0][2]).toMatchObject({ refund: true, refunded: false });

    // Estornado antes de cancelar: o e-mail diz que já voltou.
    notifyOrderCancelled.mockClear();
    seed('orders/pedido1', {
      ...paid,
      status: 'payment_expired',
      payment: { method: 'pix', txId: 'pix_1', lateCaptureTxId: 'pix_1', refundStatus: 'done' },
    });
    expect((await cancel()).status).toBe(200);
    expect(notifyOrderCancelled.mock.calls[0][2]).toMatchObject({ refund: true, refunded: true });
  });

  it('já cancelado: 400 e o estoque não volta duas vezes', async () => {
    expect((await cancel()).status).toBe(200);
    expect((await cancel()).status).toBe(400);
    expect(inv().quantity).toBe(12);
  });

  it('PIX em aberto: só libera a reserva e devolve o uso do cupom', async () => {
    seed('orders/pedido1', { ...paid, status: 'pending_payment', payment: { method: 'pix', txId: 'pix_1' } });
    expect((await cancel()).status).toBe(200);
    expect(inv()).toMatchObject({ quantity: 10, reserved: 1 });
    expect((order().payment as Record<string, unknown>).refundStatus).toBeUndefined();
    expect(releaseCouponUse).toHaveBeenCalledWith('BEMVINDO', 'cliente1');
    expect(recordShippingCollected).not.toHaveBeenCalled();
    expect(handleNfeOnOrderCancel).not.toHaveBeenCalled();
  });

  it('PIX vencido: não mexe no estoque', async () => {
    seed('orders/pedido1', { ...paid, status: 'payment_expired', payment: { method: 'pix', txId: 'pix_1' } });
    expect((await cancel()).status).toBe(200);
    expect(inv()).toMatchObject({ quantity: 10, reserved: 3 });
  });

  it('entregue: 400', async () => {
    seed('orders/pedido1', { ...paid, status: 'delivered' });
    expect((await cancel()).status).toBe(400);
    expect(inv().quantity).toBe(10);
  });

  it('motoboy sendo chamado agora: 409', async () => {
    seed('orders/pedido1', { ...paid, status: 'preparing', delivery: { dispatchLockAt: Date.now() } });
    expect((await cancel()).status).toBe(409);
    expect(order().status).toBe('preparing');
  });

  it('enviado pelos Correios: estoque só volta quando o pacote chegar', async () => {
    seed('orders/pedido1', { ...paid, status: 'shipped', delivery: { carrier: 'correios_pac' } });
    expect((await cancel()).status).toBe(200);
    expect(inv().quantity).toBe(10);
    expect(order()).toMatchObject({ status: 'cancelled', restockPending: true, payment: { refundStatus: 'pending' } });
    expect(releaseOrderPieces).not.toHaveBeenCalled();
  });

  it('corrida da Uber em andamento: cancela a corrida; se a Uber recusar, avisa', async () => {
    uberCancelDelivery.mockRejectedValueOnce(new Error('já entregue'));
    seed('orders/pedido1', {
      ...paid,
      status: 'shipped',
      delivery: { carrier: 'uber_direct', uberDirectDeliveryId: 'del_1' },
    });
    const res = await cancel();
    expect(res.status).toBe(200);
    expect(uberCancelDelivery.mock.calls[0][0]).toBe('del_1');
    expect(await res.json()).toMatchObject({ uberCancelFailed: true });
  });
});
