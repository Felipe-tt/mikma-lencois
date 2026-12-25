import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));

import { apiReq, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';
const { DELETE } = await import('./route');

const limpar = (token: string | null = 'vendedor') =>
  DELETE(apiReq('/api/orders/delete-cancelled', { method: 'DELETE', token }));
const antigo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString();
const recente = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

describe('DELETE /api/orders/delete-cancelled', () => {
  beforeEach(() => {
    resetDb();
    seed('orders/nuncaPago', { status: 'cancelled', updatedAt: antigo, payment: { method: 'pix' } });
    seed('orders/nuncaPago/interno/custos', { realPriceCents: 1200 });
    seed('orders/recente', { status: 'cancelled', updatedAt: recente, payment: { method: 'pix' } });
    seed('orders/pagoEstornado', {
      status: 'cancelled',
      updatedAt: antigo,
      payment: { method: 'pix', paidAt: antigo, refundStatus: 'done' },
    });
    // Cliente pagou depois do cancelamento: sem paidAt, com o estorno pendente.
    seed('orders/pagouDepois', {
      status: 'cancelled',
      updatedAt: antigo,
      payment: { method: 'pix', lateCaptureTxId: 'pix_x', refundStatus: 'pending' },
    });
    seed('orders/pagouDepoisEstornado', {
      status: 'cancelled',
      updatedAt: antigo,
      payment: { method: 'pix', lateCaptureTxId: 'pix_y', refundStatus: 'done' },
    });
    seed('orders/ativo', { status: 'paid', updatedAt: antigo, payment: { method: 'pix', paidAt: antigo } });
  });

  it('sem login: 401, nada apagado', async () => {
    expect((await limpar(null)).status).toBe(401);
    expect(read('orders/nuncaPago')).toBeDefined();
  });

  it('cliente: 403', async () => {
    expect((await limpar('cliente')).status).toBe(403);
    expect(read('orders/nuncaPago')).toBeDefined();
  });

  it('apaga só o cancelado antigo que nunca recebeu dinheiro, com os custos', async () => {
    const res = await limpar();
    expect(res.status).toBe(200);
    expect((await res.json()).deleted).toBe(1);
    expect(read('orders/nuncaPago')).toBeUndefined();
    expect(read('orders/nuncaPago/interno/custos')).toBeUndefined();
    expect(read('orders/recente')).toBeDefined();
    expect(read('orders/pagoEstornado')).toBeDefined();
    expect(read('orders/ativo')).toBeDefined();
  });

  it('pagamento que chegou depois do cancelamento fica (estorno pendente ou feito)', async () => {
    await limpar();
    expect(read('orders/pagouDepois')).toBeDefined();
    expect(read('orders/pagouDepoisEstornado')).toBeDefined();
  });
});
