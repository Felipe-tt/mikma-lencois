import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
type RefundResult = { ok: true; data: { id: string } } | { ok: false; status: number; error: string };
const refundCharge = vi.fn(async (..._a: unknown[]): Promise<RefundResult> => ({ ok: true, data: { id: 'ref_1' } }));
vi.mock('@/lib/abacatepayApi', () => ({ refundCharge }));
const notifyOrderRefunded = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/email/cancelledEmail', () => ({ notifyOrderRefunded }));
vi.mock('@/lib/push/notifyInApp', () => ({ notifyInApp: vi.fn(async () => {}) }));
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: vi.fn(async () => {}) }));

import { apiReq, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';
const { POST } = await import('./route');

const refund = (body: unknown = {}, token: string | null = 'vendedor') =>
  POST(apiReq('/api/orders/pedido1/refund', { token, body }), { params: Promise.resolve({ orderId: 'pedido1' }) });
const payment = () => read('orders/pedido1')?.payment as Record<string, unknown>;

const paidPix = { method: 'pix', txId: 'pix_abc', paidAt: '2026-12-01T10:00:00Z' };

describe('POST /api/orders/[orderId]/refund', () => {
  beforeEach(() => {
    resetDb();
    refundCharge.mockReset().mockResolvedValue({ ok: true, data: { id: 'ref_1' } });
    notifyOrderRefunded.mockClear();
    seed('orders/pedido1', { userId: 'cliente1', status: 'cancelled', totalCents: 25990, payment: paidPix });
  });

  it('sem login: 401', async () => {
    expect((await refund({}, null)).status).toBe(401);
    expect(refundCharge).not.toHaveBeenCalled();
  });

  it('cliente não estorna: 403', async () => {
    expect((await refund({}, 'cliente')).status).toBe(403);
    expect(refundCharge).not.toHaveBeenCalled();
  });

  it('equipe sem a segunda etapa: 403', async () => {
    expect((await refund({}, 'vendedor-sem-2fa')).status).toBe(403);
    expect(refundCharge).not.toHaveBeenCalled();
  });

  it('motivo longo demais: 400', async () => {
    expect((await refund({ reason: 'x'.repeat(301) })).status).toBe(400);
    expect(refundCharge).not.toHaveBeenCalled();
  });

  it('pedido pago e não cancelado: 400 sem chamar a AbacatePay', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'paid', totalCents: 25990, payment: paidPix });
    expect((await refund()).status).toBe(400);
    expect(refundCharge).not.toHaveBeenCalled();
  });

  it('pago por fora: 400 (devolve pelo mesmo meio)', async () => {
    seed('orders/pedido1', {
      userId: 'cliente1',
      status: 'cancelled',
      payment: { ...paidPix, confirmedManuallyBy: 'vendedor1' },
    });
    expect((await refund()).status).toBe(400);
    expect(refundCharge).not.toHaveBeenCalled();
  });

  it('PIX: estorna a cobrança transparente e fecha o pedido', async () => {
    const res = await refund({ reason: 'Cliente desistiu' });
    expect(res.status).toBe(200);
    expect(refundCharge).toHaveBeenCalledWith('transparent', 'pix_abc', 'Cliente desistiu', false);
    expect(payment()).toMatchObject({ refundStatus: 'done', refundedBy: 'vendedor1', refundId: 'ref_1' });
    expect(payment().refundClaimAt).toBeUndefined();
    expect(notifyOrderRefunded).toHaveBeenCalledTimes(1);
  });

  it('cartão pela página da AbacatePay: estorna o checkout', async () => {
    seed('orders/pedido1', {
      userId: 'cliente1',
      status: 'cancelled',
      payment: { method: 'card', checkoutId: 'bill_9', txId: 'x', paidAt: 'p' },
    });
    expect((await refund()).status).toBe(200);
    expect(refundCharge.mock.calls[0].slice(0, 2)).toEqual(['checkout', 'bill_9']);
  });

  it('pagamento que chegou depois do cancelamento: estorna essa cobrança', async () => {
    seed('orders/pedido1', {
      userId: 'cliente1',
      status: 'cancelled',
      payment: { method: 'pix', txId: 'pix_old', lateCaptureTxId: 'pix_late' },
    });
    expect((await refund()).status).toBe(200);
    expect(refundCharge.mock.calls[0].slice(0, 2)).toEqual(['transparent', 'pix_late']);
  });

  it('já estornado: 409 sem segundo estorno', async () => {
    expect((await refund()).status).toBe(200);
    expect((await refund()).status).toBe(409);
    expect(refundCharge).toHaveBeenCalledTimes(1);
  });

  it('estorno em andamento (outra aba): 409', async () => {
    seed('orders/pedido1', {
      userId: 'cliente1',
      status: 'cancelled',
      payment: { ...paidPix, refundStatus: 'processing', refundClaimAt: Date.now() },
    });
    expect((await refund()).status).toBe(409);
    expect(refundCharge).not.toHaveBeenCalled();
  });

  it('AbacatePay recusou: 502 e libera para tentar de novo', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    refundCharge.mockResolvedValue({ ok: false, status: 400, error: 'Insufficient balance' });
    const res = await refund();
    expect(res.status).toBe(502);
    const { error } = await res.json();
    expect(error).toBe(
      'O estorno não foi aceito agora. Tente de novo daqui a pouco. Se continuar, devolva o dinheiro por fora e marque como feito.',
    );
    expect(error).not.toMatch(/abacate|insufficient/i);
    expect(String(log.mock.calls[0])).toContain('Insufficient balance');
    log.mockRestore();
    expect(payment().refundStatus).toBe('pending');
    expect(notifyOrderRefunded).not.toHaveBeenCalled();
  });

  it('AbacatePay não respondeu: 504 e fica em andamento (pode ter estornado)', async () => {
    refundCharge.mockResolvedValue({ ok: false, status: 0, error: 'timeout' });
    expect((await refund()).status).toBe(504);
    expect(payment().refundStatus).toBe('processing');
    expect((await refund()).status).toBe(409);
    expect(refundCharge).toHaveBeenCalledTimes(1);
  });
});
