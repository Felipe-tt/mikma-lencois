import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeDocRef, read, reads, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
const { readShippingLedger } = await import('./shipping-ledger');

describe('readShippingLedger', () => {
  beforeEach(() => resetDb());

  it('usa o saldo gravado sem ler os pedidos', async () => {
    seed('orders/p1', { status: 'paid', shippingCents: 999 });
    // O fake não guarda função: o Timestamp (toDate) entra pela leitura.
    vi.spyOn(FakeDocRef.prototype, 'get').mockResolvedValueOnce({
      exists: true,
      id: 'shipping-ledger',
      ref: new FakeDocRef('stats/shipping-ledger'),
      get: () => undefined,
      data: () => ({
        collectedCents: 5000,
        spentCents: 7000,
        updatedAt: { toDate: () => new Date('2026-12-01T00:00:00Z') },
      }),
    });
    expect(await readShippingLedger()).toEqual({
      collectedCents: 5000,
      spentCents: 7000,
      balanceCents: -2000,
      updatedAt: '2026-12-01T00:00:00.000Z',
    });
    expect(reads.docs).toBe(0);
  });

  it('sem saldo gravado: refaz a partir dos pedidos e grava', async () => {
    seed('orders/p1', { status: 'paid', shippingCents: 1200 });
    seed('orders/p2', { status: 'cancelled', shippingCents: 800 });
    const r = await readShippingLedger();
    expect(r).toMatchObject({ collectedCents: 1200, spentCents: 0, balanceCents: 1200 });
    expect(read('stats/shipping-ledger')).toMatchObject({ collectedCents: 1200, spentCents: 0 });
  });
});
