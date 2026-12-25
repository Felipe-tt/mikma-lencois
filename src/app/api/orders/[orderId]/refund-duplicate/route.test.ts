import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
type RefundResult = { ok: true; data: { id: string } } | { ok: false; status: number; error: string };
const refundCharge = vi.fn(async (..._a: unknown[]): Promise<RefundResult> => ({ ok: true, data: { id: 'ref_1' } }));
vi.mock('@/lib/abacatepayApi', () => ({ refundCharge }));
const notifyDuplicateRefunded = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/email/cancelledEmail', () => ({ notifyDuplicateRefunded }));
const { POST } = await import('./route');

const refund = (body: unknown = { chargeId: 'pix_dup' }, token: string | null = 'vendedor') =>
  POST(apiReq('/api/orders/pedido1/refund-duplicate', { token, body }), {
    params: Promise.resolve({ orderId: 'pedido1' }),
  });
const payment = () => read('orders/pedido1')?.payment as Record<string, unknown>;

describe('POST /api/orders/[orderId]/refund-duplicate', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    refundCharge.mockResolvedValue({ ok: true, data: { id: 'ref_1' } });
    seed('orders/pedido1', {
      userId: 'cliente1',
      status: 'paid',
      payment: { method: 'pix', txId: 'pix_abc', paidAt: 'p', duplicateTxIds: ['pix_dup', 'bill_2'] },
    });
  });

  it('sem login: 401', async () => {
    expect((await refund(undefined, null)).status).toBe(401);
    expect(refundCharge).not.toHaveBeenCalled();
  });

  it('cliente: 403', async () => {
    expect((await refund(undefined, 'cliente')).status).toBe(403);
    expect(refundCharge).not.toHaveBeenCalled();
  });

  it('id de cobrança fora do formato: 400', async () => {
    expect((await refund({ chargeId: 'a.b' })).status).toBe(400);
    expect((await refund({})).status).toBe(400);
    expect(refundCharge).not.toHaveBeenCalled();
  });

  it('cobrança que pagou o pedido (não é a em dobro): 400', async () => {
    expect((await refund({ chargeId: 'pix_abc' })).status).toBe(400);
    expect(refundCharge).not.toHaveBeenCalled();
  });

  it('pedido que não existe: 404', async () => {
    const res = await POST(
      apiReq('/api/orders/x/refund-duplicate', { token: 'vendedor', body: { chargeId: 'pix_dup' } }),
      { params: Promise.resolve({ orderId: 'x' }) },
    );
    expect(res.status).toBe(404);
  });

  it('estorna a cobrança em dobro e o pedido segue pago', async () => {
    expect((await refund()).status).toBe(200);
    expect(refundCharge.mock.calls[0].slice(0, 2)).toEqual(['transparent', 'pix_dup']);
    expect(read('orders/pedido1')?.status).toBe('paid');
    expect(payment().duplicateRefundedTxIds).toEqual(['pix_dup']);
    expect(payment().refundStatus).toBeUndefined();
    expect((payment().duplicateRefundClaims as Record<string, unknown>)?.pix_dup).toBeUndefined();
    expect(notifyDuplicateRefunded).toHaveBeenCalledTimes(1);
  });

  it('cobrança da página da AbacatePay: estorna como checkout', async () => {
    await refund({ chargeId: 'bill_2' });
    expect(refundCharge.mock.calls[0].slice(0, 2)).toEqual(['checkout', 'bill_2']);
  });

  it('já estornada: 409 sem segundo estorno', async () => {
    expect((await refund()).status).toBe(200);
    expect((await refund()).status).toBe(409);
    expect(refundCharge).toHaveBeenCalledTimes(1);
  });

  it('AbacatePay sem resposta: 504 e a trava segura o segundo clique', async () => {
    refundCharge.mockResolvedValue({ ok: false, status: 0, error: 'timeout' });
    expect((await refund()).status).toBe(504);
    expect((await refund()).status).toBe(409);
    expect(refundCharge).toHaveBeenCalledTimes(1);
  });

  it('AbacatePay recusou: 502 e solta a trava', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    refundCharge.mockResolvedValue({ ok: false, status: 400, error: 'Insufficient balance' });
    const res = await refund();
    expect(res.status).toBe(502);
    const { error } = await res.json();
    expect(error).toBe('O estorno não foi aceito agora. Tente de novo daqui a pouco.');
    expect(error).not.toMatch(/abacate|insufficient/i);
    expect(String(log.mock.calls[0])).toContain('Insufficient balance');
    log.mockRestore();
    refundCharge.mockResolvedValue({ ok: true, data: { id: 'ref_2' } });
    expect((await refund()).status).toBe(200);
  });

  it('aviso do estorno chegou antes: não manda o e-mail de novo', async () => {
    refundCharge.mockImplementation(async () => {
      seed('orders/pedido1', {
        ...read('orders/pedido1'),
        payment: { ...payment(), duplicateRefundedTxIds: ['pix_dup'] },
      });
      return { ok: true, data: { id: 'ref_1' } };
    });
    expect((await refund()).status).toBe(200);
    expect(notifyDuplicateRefunded).not.toHaveBeenCalled();
  });
});
