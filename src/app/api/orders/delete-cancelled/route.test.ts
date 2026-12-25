import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
const { DELETE } = await import('./route');

const purge = (token: string | null = 'vendedor') =>
  DELETE(apiReq('/api/orders/delete-cancelled', { method: 'DELETE', token }));
const old = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString();
const recent = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

describe('DELETE /api/orders/delete-cancelled', () => {
  beforeEach(() => {
    resetDb();
    seed('orders/nuncaPago', { status: 'cancelled', updatedAt: old, payment: { method: 'pix' } });
    seed('orders/nuncaPago/interno/custos', { realPriceCents: 1200 });
    seed('orders/recente', { status: 'cancelled', updatedAt: recent, payment: { method: 'pix' } });
    seed('orders/pagoEstornado', {
      status: 'cancelled',
      updatedAt: old,
      payment: { method: 'pix', paidAt: old, refundStatus: 'done' },
    });
    // Cliente pagou depois do cancelamento: sem paidAt, com o estorno pendente.
    seed('orders/pagouDepois', {
      status: 'cancelled',
      updatedAt: old,
      payment: { method: 'pix', lateCaptureTxId: 'pix_x', refundStatus: 'pending' },
    });
    seed('orders/pagouDepoisEstornado', {
      status: 'cancelled',
      updatedAt: old,
      payment: { method: 'pix', lateCaptureTxId: 'pix_y', refundStatus: 'done' },
    });
    seed('orders/ativo', { status: 'paid', updatedAt: old, payment: { method: 'pix', paidAt: old } });
  });

  it('sem login: 401, nada apagado', async () => {
    expect((await purge(null)).status).toBe(401);
    expect(read('orders/nuncaPago')).toBeDefined();
  });

  it('cliente: 403', async () => {
    expect((await purge('cliente')).status).toBe(403);
    expect(read('orders/nuncaPago')).toBeDefined();
  });

  it('apaga só o cancelado antigo que nunca recebeu dinheiro, com os custos', async () => {
    const res = await purge();
    expect(res.status).toBe(200);
    expect((await res.json()).deleted).toBe(1);
    expect(read('orders/nuncaPago')).toBeUndefined();
    expect(read('orders/nuncaPago/interno/custos')).toBeUndefined();
    expect(read('orders/recente')).toBeDefined();
    expect(read('orders/pagoEstornado')).toBeDefined();
    expect(read('orders/ativo')).toBeDefined();
  });

  it('pagamento que chegou depois do cancelamento fica (estorno pendente ou feito)', async () => {
    await purge();
    expect(read('orders/pagouDepois')).toBeDefined();
    expect(read('orders/pagouDepoisEstornado')).toBeDefined();
  });
});
