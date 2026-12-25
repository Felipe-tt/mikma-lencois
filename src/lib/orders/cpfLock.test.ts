import { beforeEach, describe, expect, it, vi } from 'vitest';

import { reads, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
const { hasEverPaidOrder } = await import('./cpfLock');

describe('hasEverPaidOrder', () => {
  beforeEach(() => resetDb());

  it.each([
    ['pago', { status: 'paid', payment: { paidAt: 'ts' } }],
    ['entregue', { status: 'delivered', payment: { paidAt: 'ts' } }],
    ['cancelado depois de pago', { status: 'cancelled', payment: { paidAt: 'ts', refundStatus: 'done' } }],
    ['pago depois de expirar', { status: 'payment_expired', payment: { lateCaptureTxId: 'tx1' } }],
    ['pago depois de cancelado', { status: 'cancelled', payment: { lateCaptureTxId: 'tx1' } }],
  ])('pedido %s trava o CPF', async (_, order) => {
    seed('orders/p1', { userId: 'u1', ...order });
    expect(await hasEverPaidOrder('u1')).toBe(true);
  });

  it('sem pagamento não trava (pendente, vencido, cancelado sem pagar, pedido de outra conta)', async () => {
    seed('orders/p1', { userId: 'u1', status: 'pending_payment', payment: {} });
    seed('orders/p2', { userId: 'u1', status: 'payment_expired', payment: {} });
    seed('orders/p3', { userId: 'u1', status: 'cancelled' });
    seed('orders/p4', { userId: 'u2', status: 'cancelled', payment: { paidAt: 'ts' } });
    expect(await hasEverPaidOrder('u1')).toBe(false);
  });

  it('lê no máximo um pedido por consulta, mesmo com muitos cancelados', async () => {
    for (let i = 0; i < 30; i++) {
      seed(`orders/c${i}`, { userId: 'u1', status: i % 2 ? 'cancelled' : 'payment_expired', payment: {} });
    }
    seed('orders/pago', { userId: 'u1', status: 'cancelled', payment: { paidAt: 'ts' } });
    expect(await hasEverPaidOrder('u1')).toBe(true);
    expect(reads.docs).toBeLessThanOrEqual(2);
  });
});

describe('hasEverPaidOrder sem o índice novo ainda', () => {
  beforeEach(() => resetDb());

  it('índice sendo criado (FAILED_PRECONDITION): lê os encerrados como antes', async () => {
    const { FakeQuery } = await import('@/app/api/__tests__/fakeFirestore');
    const orderBy = vi.spyOn(FakeQuery.prototype, 'orderBy').mockImplementation(() => {
      throw Object.assign(new Error('index'), { code: 9 });
    });
    seed('orders/p1', { userId: 'u1', status: 'cancelled', payment: {} });
    expect(await hasEverPaidOrder('u1')).toBe(false);
    seed('orders/p2', { userId: 'u1', status: 'payment_expired', payment: { lateCaptureTxId: 'tx' } });
    expect(await hasEverPaidOrder('u1')).toBe(true);
    orderBy.mockImplementation(() => {
      throw Object.assign(new Error('outro'), { code: 14 });
    });
    await expect(hasEverPaidOrder('u1')).rejects.toThrow('outro');
    orderBy.mockRestore();
  });
});
