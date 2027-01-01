import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/inventory/revalidateStock', () => ({ revalidateStock: () => {}, revalidateOrderStock: () => {} }));
const notifyOrderCancelled = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/email/cancelledEmail', () => ({ notifyOrderCancelled }));
const getTransparent = vi.fn();
vi.mock('@/lib/payments/abacatepayApi', async () => ({
  ...(await vi.importActual<object>('@/lib/payments/abacatepayApi')),
  getTransparent,
}));
const { syncOrderPayment } = await import('./syncPayment');

describe('syncOrderPayment: cartão em análise', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    seed('inventory/p1_casal', { quantity: 5, reserved: 2 });
    seed('orders/o1', {
      userId: 'cliente1',
      status: 'pending_payment',
      totalCents: 10000,
      items: [{ sku: 'p1_casal', productId: 'p1', quantity: 2 }],
      payment: { method: 'card', txId: 'card_1', onSite: true },
      timeline: [],
    });
  });

  it('recusado pelo banco: cancela, devolve o estoque e avisa', async () => {
    getTransparent.mockResolvedValue({ ok: true, data: { status: 'FAILED' } });
    expect(await syncOrderPayment('o1')).toBe('expired');
    expect(read('orders/o1')).toMatchObject({ status: 'cancelled' });
    expect(read('inventory/p1_casal')).toMatchObject({ quantity: 5, reserved: 0 });
    expect(notifyOrderCancelled).toHaveBeenCalledTimes(1);
  });

  it('ainda em análise: não mexe em nada', async () => {
    getTransparent.mockResolvedValue({ ok: true, data: { status: 'PENDING' } });
    expect(await syncOrderPayment('o1')).toBe('pending');
    expect(read('orders/o1')).toMatchObject({ status: 'pending_payment' });
  });
});
