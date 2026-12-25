import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/security', () => ({
  verifyAuth: async () => ({ ok: true, decoded: { uid: 'seller1' } }),
  limitPerMinute: async () => null,
}));

const { reads, resetDb, seed } = await import('@/app/api/__tests__/fakeFirestore');
const { GET } = await import('./route');

describe('auditoria de estoque: leitura', () => {
  it('acha o cancelado pago sem ler todos os cancelados da loja', async () => {
    resetDb();
    seed('inventory/p1_v1', { productId: 'p1', reserved: 0 });
    for (let i = 0; i < 50; i++) seed(`orders/c${i}`, { status: 'cancelled', payment: { method: 'pix' } });
    seed('orders/pago', {
      status: 'cancelled',
      totalCents: 9900,
      payment: { method: 'pix', paidAt: '2026-03-01T10:00:00.000Z' },
    });
    const res = await GET(new NextRequest('https://x/api/painel/inventory-audit'));
    const body = await res.json();
    expect(body.summary.suspiciousCancellationCount).toBe(1);
    expect(body.suspiciousCancellations[0]).toMatchObject({ orderId: 'pago', totalCents: 9900 });
    expect(reads.docs).toBeLessThan(5);
  });
});
