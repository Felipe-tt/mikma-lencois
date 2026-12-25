import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
const notifyOrderRefunded = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/email/cancelledEmail', () => ({ notifyOrderRefunded }));
const { POST } = await import('./route');

const markRefunded = (body: unknown = {}, token: string | null = 'vendedor') =>
  POST(apiReq('/api/orders/pedido1/mark-refunded', { token, body }), {
    params: Promise.resolve({ orderId: 'pedido1' }),
  });

describe('POST /api/orders/[orderId]/mark-refunded', () => {
  beforeEach(() => {
    resetDb();
    notifyOrderRefunded.mockClear();
    seed('orders/pedido1', { userId: 'cliente1', status: 'cancelled', payment: { paidAt: '2026-12-01T10:00:00Z' } });
  });

  it('sem login: 401', async () => {
    expect((await markRefunded({}, null)).status).toBe(401);
  });

  it('cliente não registra estorno: 403', async () => {
    expect((await markRefunded({}, 'cliente')).status).toBe(403);
    expect((read('orders/pedido1')?.payment as Record<string, unknown>).refundStatus).toBeUndefined();
  });

  it('equipe sem a segunda etapa: 403', async () => {
    expect((await markRefunded({}, 'vendedor-sem-2fa')).status).toBe(403);
  });

  it('observação longa demais: 400', async () => {
    expect((await markRefunded({ note: 'x'.repeat(301) })).status).toBe(400);
  });

  it('pedido inexistente: 404', async () => {
    resetDb();
    expect((await markRefunded()).status).toBe(404);
  });

  it('pedido pago e não cancelado não tem estorno: 400', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'paid', payment: { paidAt: '2026-12-01T10:00:00Z' } });
    expect((await markRefunded()).status).toBe(400);
  });

  it('cancelado sem pagamento não tem estorno: 400', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'cancelled', payment: {} });
    expect((await markRefunded()).status).toBe(400);
    expect(notifyOrderRefunded).not.toHaveBeenCalled();
  });

  it('registra o estorno, quem fez e avisa o cliente uma vez', async () => {
    const res = await markRefunded({ note: 'PIX devolvido' });
    expect(res.status).toBe(200);
    const order = read('orders/pedido1')!;
    expect(order.payment).toMatchObject({ refundStatus: 'done', refundedBy: 'vendedor1' });
    // O cliente lê o pedido: lá fica só "Estorno"; quem fez e a observação, com a equipe.
    expect(order.timeline).toEqual([expect.objectContaining({ status: 'cancelled', note: 'Estorno' })]);
    expect(read('orders/pedido1/interno/custos')?.timeline).toEqual([
      expect.objectContaining({ note: expect.stringContaining('PIX devolvido') }),
    ]);
    expect(notifyOrderRefunded).toHaveBeenCalledTimes(1);

    expect((await markRefunded()).status).toBe(409);
    expect(notifyOrderRefunded).toHaveBeenCalledTimes(1);
  });

  it('pagamento que chegou depois do cancelamento também pode ser registrado', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'cancelled', payment: { lateCaptureTxId: 'pix_123' } });
    expect((await markRefunded()).status).toBe(200);
  });
});
