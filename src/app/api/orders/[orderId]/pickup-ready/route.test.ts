import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
vi.mock('@/lib/settings/settings', () => ({ getSettings: async () => ({ storeAddress: 'Rua da Fábrica' }) }));
vi.mock('@/lib/auth/guestAccess', () => ({ GUEST_EMAIL_LINK_TTL_MS: 1, guestOrderLink: () => undefined }));
const sendEmail = vi.fn(async (..._a: unknown[]) => ({ ok: true }));
vi.mock('@/lib/email/send', () => ({ sendEmail }));

const { POST } = await import('./route');

const ready = (token: string | null = 'admin') =>
  POST(apiReq('/api/orders/pedido1/pickup-ready', { token }), { params: Promise.resolve({ orderId: 'pedido1' }) });
const order = (extra: Record<string, unknown> = {}) =>
  seed('orders/pedido1', {
    userId: 'cliente1',
    status: 'preparing',
    items: [],
    totalCents: 0,
    payment: { method: 'pix' },
    delivery: { carrier: 'pickup' },
    ...extra,
  });

describe('POST /api/orders/[orderId]/pickup-ready', () => {
  beforeEach(() => {
    resetDb();
    sendEmail.mockClear();
    order();
    seed('users/cliente1', { email: 'maria@example.com', name: 'Maria Silva' });
  });

  it('só a equipe: sem login 401, cliente 403', async () => {
    expect((await ready(null)).status).toBe(401);
    expect((await ready('cliente')).status).toBe(403);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('marca pronto e manda um e-mail só, mesmo com dois toques', async () => {
    const res = await ready();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, emailed: true });
    const saved = read('orders/pedido1')!;
    expect(saved.status).toBe('preparing');
    expect(saved.delivery).toEqual({ carrier: 'pickup', readyAt: expect.any(String) });
    expect(saved.timeline).toEqual([expect.objectContaining({ status: 'ready_for_pickup' })]);
    expect((await ready()).status).toBe(409);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'maria@example.com', subject: expect.stringContaining('pronto para retirar') }),
    );
  });

  it.each(['paid', 'delivered', 'cancelled'])('pedido %s: 409', async status => {
    order({ status });
    expect((await ready()).status).toBe(409);
  });

  it('entrega não tem retirada: 400', async () => {
    order({ delivery: { carrier: 'correios_pac' } });
    expect((await ready()).status).toBe(400);
  });

  it('cliente desistiu: não avisa', async () => {
    order({ cancelRequest: { at: '2026-12-01T12:00:00Z' } });
    expect((await ready()).status).toBe(409);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('e-mail falhou: o pedido fica pronto e a equipe fica sabendo', async () => {
    sendEmail.mockRejectedValueOnce(new Error('fora do ar'));
    const res = await ready();
    expect(await res.json()).toEqual({ ok: true, emailed: false });
    expect((read('orders/pedido1')!.delivery as { readyAt?: string }).readyAt).toBeTruthy();
  });
});
