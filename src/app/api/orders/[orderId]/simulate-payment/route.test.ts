import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));

import { apiReq, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';
const { POST } = await import('./route');

const simulate = (token: string | null = 'vendedor') =>
  POST(apiReq('/api/orders/pedido1/simulate-payment', { token }), { params: Promise.resolve({ orderId: 'pedido1' }) });
const fetchMock = vi.fn(async (..._a: unknown[]) => new Response('{}', { status: 200 }));

describe('POST /api/orders/[orderId]/simulate-payment', () => {
  beforeEach(() => {
    resetDb();
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('ABACATEPAY_SANDBOX_API_KEY', 'chave-teste');
    seed('orders/pedido1', { userId: 'cliente1', status: 'pending_payment', payment: { method: 'pix', txId: 'pix_t', abacateSandbox: true } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('sem login: 401', async () => {
    expect((await simulate(null)).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('cliente não simula pagamento: 403', async () => {
    expect((await simulate('cliente')).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('pedido de produção: 400, nunca chama a AbacatePay', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'pending_payment', payment: { method: 'pix', txId: 'pix_p' } });
    expect((await simulate()).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('pedido já pago ou de cartão: 400', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'paid', payment: { method: 'pix', txId: 'pix_t', abacateSandbox: true } });
    expect((await simulate()).status).toBe(400);
    seed('orders/pedido1', { userId: 'cliente1', status: 'pending_payment', payment: { method: 'card', txId: 'card_t', abacateSandbox: true } });
    expect((await simulate()).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('pedido que não existe: 404', async () => {
    const res = await POST(apiReq('/api/orders/x/simulate-payment', { token: 'vendedor' }), { params: Promise.resolve({ orderId: 'x' }) });
    expect(res.status).toBe(404);
  });

  it('PIX de teste: pede a simulação com a chave de teste e não mexe no pedido', async () => {
    expect((await simulate()).status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('simulate-payment?id=pix_t');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer chave-teste');
    expect(read('orders/pedido1')?.status).toBe('pending_payment');
  });

  it('AbacatePay recusou: 502', async () => {
    fetchMock.mockResolvedValueOnce(new Response('erro', { status: 400 }));
    expect((await simulate()).status).toBe(502);
  });
});
