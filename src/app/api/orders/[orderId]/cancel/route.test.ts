import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
let trusted = true;
vi.mock('@/lib/auth/loginTicket', () => ({
  requireTrustedLogin: async () => (trusted ? null : NextResponse.json({ error: 'login_check' }, { status: 403 })),
}));
const releaseCouponUse = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/orders/couponUsage', () => ({ releaseCouponUse }));
const notifyOrderCancelled = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/email/cancelledEmail', () => ({ notifyOrderCancelled }));
const archiveOrderProduct = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/abacatepayApi', () => ({ archiveOrderProduct }));

const { POST } = await import('./route');

const cancel = (token: string | null = 'cliente', orderId = 'pedido1') =>
  POST(apiReq(`/api/orders/${orderId}/cancel`, { token }), { params: Promise.resolve({ orderId }) });

const items = [{ sku: 'lencol1_casal', productId: 'lencol1', quantity: 2 }];

describe('POST /api/orders/[orderId]/cancel', () => {
  beforeEach(() => {
    resetDb();
    trusted = true;
    vi.clearAllMocks();
    seed('orders/pedido1', { userId: 'cliente1', status: 'pending_payment', items, couponCode: 'BEMVINDO' });
    seed('inventory/lencol1_casal', { quantity: 10, reserved: 5 });
  });

  it('sem login: 401', async () => {
    expect((await cancel(null)).status).toBe(401);
    expect(read('orders/pedido1')?.status).toBe('pending_payment');
  });

  it('login sem a checagem do site: 403', async () => {
    trusted = false;
    expect((await cancel()).status).toBe(403);
    expect(read('orders/pedido1')?.status).toBe('pending_payment');
  });

  it('pedido de outra pessoa: 403 e nada muda', async () => {
    expect((await cancel('outro')).status).toBe(403);
    expect(read('orders/pedido1')?.status).toBe('pending_payment');
    expect(read('inventory/lencol1_casal')?.reserved).toBe(5);
    expect(releaseCouponUse).not.toHaveBeenCalled();
  });

  it('pedido inexistente: 404', async () => {
    expect((await cancel('cliente', 'nada')).status).toBe(404);
  });

  it.each(['paid', 'preparing', 'shipped', 'delivered', 'cancelled'])(
    'pedido %s não é cancelado pelo cliente',
    async status => {
      seed('orders/pedido1', { userId: 'cliente1', status, items });
      expect((await cancel()).status).toBe(400);
      expect(read('orders/pedido1')?.status).toBe(status);
      expect(read('inventory/lencol1_casal')?.reserved).toBe(5);
    },
  );

  it('aguardando pagamento: cancela, devolve a reserva e o cupom', async () => {
    const res = await cancel();
    expect(res.status).toBe(200);
    const order = read('orders/pedido1')!;
    expect(order.status).toBe('cancelled');
    expect(order.timeline).toEqual([expect.objectContaining({ status: 'cancelled', note: 'Cancelado pelo cliente' })]);
    expect(read('inventory/lencol1_casal')).toMatchObject({ quantity: 10, reserved: 3 });
    expect(releaseCouponUse).toHaveBeenCalledWith('BEMVINDO', 'cliente1');
    expect(notifyOrderCancelled).toHaveBeenCalledWith('pedido1', expect.anything(), {
      refund: false,
      byCustomer: true,
    });
  });

  it('PIX vencido: cancela sem mexer na reserva (já liberada)', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'payment_expired', items });
    expect((await cancel()).status).toBe(200);
    expect(read('orders/pedido1')?.status).toBe('cancelled');
    expect(read('inventory/lencol1_casal')?.reserved).toBe(5);
  });

  it('segundo clique não devolve a reserva de novo', async () => {
    expect((await cancel()).status).toBe(200);
    expect((await cancel()).status).toBe(400);
    expect(read('inventory/lencol1_casal')?.reserved).toBe(3);
    expect(releaseCouponUse).toHaveBeenCalledTimes(1);
  });
});
