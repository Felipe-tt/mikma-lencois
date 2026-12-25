import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';
import { rateLimit } from '@/lib/rateLimit';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
const syncOrderPayment = vi.fn(async (..._a: unknown[]) => 'paid');
vi.mock('@/lib/orders/syncPayment', () => ({ syncOrderPayment }));
const { POST } = await import('./route');

const check = (token: string | null = 'cliente', orderId = 'pedido1') =>
  POST(apiReq(`/api/orders/${orderId}/check-payment`, { token }), { params: Promise.resolve({ orderId }) });

describe('POST /api/orders/[orderId]/check-payment', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    vi.mocked(rateLimit).mockResolvedValue(true);
    syncOrderPayment.mockResolvedValue('paid');
    seed('orders/pedido1', { userId: 'cliente1', status: 'pending_payment' });
  });

  it('sem login: 401', async () => {
    expect((await check(null)).status).toBe(401);
    expect(syncOrderPayment).not.toHaveBeenCalled();
  });

  it('pedido de outra pessoa: 403 sem consultar', async () => {
    expect((await check('outro')).status).toBe(403);
    expect(syncOrderPayment).not.toHaveBeenCalled();
  });

  it('pedido que não existe: 404', async () => {
    expect((await check('cliente', 'naoexiste')).status).toBe(404);
  });

  it('dono: consulta e devolve o resultado', async () => {
    const res = await check();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'paid' });
    expect(syncOrderPayment).toHaveBeenCalledWith('pedido1');
  });

  it('equipe com a segunda etapa consulta pedido de cliente', async () => {
    expect((await check('vendedor')).status).toBe(200);
  });

  it('equipe sem a segunda etapa não vale como equipe: 403', async () => {
    expect((await check('vendedor-sem-2fa')).status).toBe(403);
  });

  it('acima do limite: responde pendente sem consultar a AbacatePay', async () => {
    vi.mocked(rateLimit).mockResolvedValue(false);
    expect(await (await check()).json()).toEqual({ status: 'pending' });
    expect(syncOrderPayment).not.toHaveBeenCalled();
  });

  it('falha na consulta: 502', async () => {
    syncOrderPayment.mockRejectedValue(new Error('rede'));
    expect((await check()).status).toBe(502);
  });
});
