import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, paths, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
let trusted = true;
vi.mock('@/lib/auth/loginTicket', () => ({
  requireTrustedLogin: async () => (trusted ? null : NextResponse.json({ error: 'login_check' }, { status: 403 })),
}));
const notifyWithdrawalReceived = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/email/cancelledEmail', () => ({ notifyWithdrawalReceived }));
const notifySeller = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller }));

const { POST, DELETE } = await import('./route');

const ctx = { params: Promise.resolve({ orderId: 'pedido1' }) };
const desistir = (token: string | null = 'cliente') => POST(apiReq('/api/orders/pedido1/desistir', { token }), ctx);
const manter = (token: string | null = 'cliente') =>
  DELETE(apiReq('/api/orders/pedido1/desistir', { method: 'DELETE', token }), ctx);
const order = () => read('orders/pedido1') as Record<string, unknown>;

describe('/api/orders/[orderId]/desistir', () => {
  beforeEach(() => {
    resetDb();
    trusted = true;
    vi.clearAllMocks();
    seed('orders/pedido1', { userId: 'cliente1', status: 'paid', totalCents: 25990 });
  });

  it('sem login: 401', async () => {
    expect((await desistir(null)).status).toBe(401);
    expect((await manter(null)).status).toBe(401);
  });

  it('login sem a checagem do site: 403', async () => {
    trusted = false;
    expect((await desistir()).status).toBe(403);
    expect(order().cancelRequest).toBeUndefined();
  });

  it('pedido de outra pessoa: 404 (não diz que existe)', async () => {
    expect((await desistir('outro')).status).toBe(404);
    expect(order().cancelRequest).toBeUndefined();
  });

  it('pago: marca a desistência, avisa cliente e equipe; não cancela sozinho', async () => {
    const res = await desistir();
    expect(res.status).toBe(200);
    expect(order().status).toBe('paid');
    expect(order().cancelRequest).toMatchObject({ at: expect.any(String) });
    expect(notifyWithdrawalReceived).toHaveBeenCalledTimes(1);
    expect(notifySeller).toHaveBeenCalledTimes(1);
    expect(paths('notifications/seller/items/')).toHaveLength(1);
  });

  it('segundo clique: mesma data, sem novos avisos', async () => {
    const first = await (await desistir()).json();
    const again = await (await desistir()).json();
    expect(again.at).toBe(first.at);
    expect(notifyWithdrawalReceived).toHaveBeenCalledTimes(1);
    expect((order().timeline as unknown[]).length).toBe(1);
  });

  it('não pago, entregue ou cancelado: 409', async () => {
    for (const status of ['pending_payment', 'delivered', 'cancelled']) {
      seed('orders/pedido1', { userId: 'cliente1', status });
      expect((await desistir()).status).toBe(409);
    }
    expect(notifyWithdrawalReceived).not.toHaveBeenCalled();
  });

  it('manter o pedido: tira a marca', async () => {
    await desistir();
    expect((await manter()).status).toBe(200);
    expect(order().cancelRequest).toBeUndefined();
  });

  it('manter: outra pessoa não mexe (404); a equipe com a segunda etapa pode', async () => {
    await desistir();
    expect((await manter('outro')).status).toBe(404);
    expect(order().cancelRequest).toBeDefined();
    // Equipe sem a segunda etapa vale como cliente comum.
    expect((await manter('vendedor-sem-2fa')).status).toBe(404);
    expect((await manter('vendedor')).status).toBe(200);
    expect(order().cancelRequest).toBeUndefined();
  });

  it('manter depois de cancelado: 409', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'cancelled', cancelRequest: { at: 'x' } });
    expect((await manter()).status).toBe(409);
  });
});
