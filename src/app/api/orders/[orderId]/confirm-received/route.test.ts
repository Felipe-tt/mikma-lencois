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
const sendEmail = vi.fn(async (..._a: unknown[]) => ({ ok: true }));
vi.mock('@/lib/email', () => ({ sendEmail }));
vi.mock('@/lib/email/orderStatusEmails', () => ({
  buildDelivered: () => ({ subject: 'Entregue', html: '<p/>', text: '' }),
}));
vi.mock('@/lib/guestAccess', () => ({ GUEST_EMAIL_LINK_TTL_MS: 1, guestOrderLink: () => undefined }));

const { POST } = await import('./route');

const confirm = (token: string | null = 'cliente') =>
  POST(apiReq('/api/orders/pedido1/confirm-received', { token }), { params: Promise.resolve({ orderId: 'pedido1' }) });

describe('POST /api/orders/[orderId]/confirm-received', () => {
  beforeEach(() => {
    resetDb();
    trusted = true;
    sendEmail.mockClear();
    seed('orders/pedido1', { userId: 'cliente1', status: 'shipped', delivery: { carrier: 'correios_sedex' } });
    seed('users/cliente1', { email: 'maria@example.com', name: 'Maria Silva' });
  });

  it('sem login: 401', async () => {
    expect((await confirm(null)).status).toBe(401);
    expect(read('orders/pedido1')?.status).toBe('shipped');
  });

  it('login sem a checagem do site: 403', async () => {
    trusted = false;
    expect((await confirm()).status).toBe(403);
    expect(read('orders/pedido1')?.status).toBe('shipped');
  });

  it('pedido de outra pessoa: 403', async () => {
    expect((await confirm('outro')).status).toBe(403);
    expect(read('orders/pedido1')?.status).toBe('shipped');
  });

  it('pedido inexistente: 404', async () => {
    resetDb();
    expect((await confirm()).status).toBe(404);
  });

  it.each(['paid', 'preparing', 'delivered', 'cancelled'])('pedido %s: 400', async status => {
    seed('orders/pedido1', { userId: 'cliente1', status, delivery: { carrier: 'correios_sedex' } });
    expect((await confirm()).status).toBe(400);
    expect(read('orders/pedido1')?.status).toBe(status);
  });

  it('retirada na loja é confirmada no balcão: 400', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'shipped', delivery: { carrier: 'pickup' } });
    expect((await confirm()).status).toBe(400);
    expect(read('orders/pedido1')?.status).toBe('shipped');
  });

  it('marca entregue, avisa a loja e manda um e-mail', async () => {
    expect((await confirm()).status).toBe(200);
    const order = read('orders/pedido1')!;
    expect(order.status).toBe('delivered');
    expect(order.timeline).toEqual([expect.objectContaining({ status: 'delivered', note: 'Confirmado pelo cliente' })]);
    expect(paths('notifications/seller/items/')).toHaveLength(1);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'maria@example.com' }));

    expect((await confirm()).status).toBe(400);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});
