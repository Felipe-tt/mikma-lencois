import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  ledger: undefined as Record<string, unknown> | undefined,
  ordersRead: 0,
  orders: [] as Record<string, unknown>[],
}));

vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'agora', increment: (n: number) => n } }));
vi.mock('@/lib/firebase/admin', () => {
  const ledgerRef = {
    get: async () => ({ exists: !!h.ledger, data: () => h.ledger }),
    set: async (d: Record<string, unknown>) => { h.ledger = d; },
  };
  const orders = {
    select: () => orders,
    get: async () => {
      h.ordersRead += h.orders.length;
      return { docs: h.orders.map(o => ({ data: () => o })) };
    },
  };
  return {
    adminDb: {
      collection: (c: string) => (c === 'stats' ? { doc: () => ledgerRef } : orders),
      collectionGroup: () => ({ get: async () => ({ docs: [] }) }),
    },
  };
});

const { readShippingLedger } = await import('./shipping-ledger');

describe('readShippingLedger', () => {
  beforeEach(() => { h.ledger = undefined; h.ordersRead = 0; h.orders = []; });

  it('usa o saldo gravado sem ler os pedidos', async () => {
    h.ledger = { collectedCents: 5000, spentCents: 7000, updatedAt: { toDate: () => new Date('2026-12-01T00:00:00Z') } };
    h.orders = [{ status: 'paid', shippingCents: 999 }];
    expect(await readShippingLedger()).toEqual({ collectedCents: 5000, spentCents: 7000, balanceCents: -2000, updatedAt: '2026-12-01T00:00:00.000Z' });
    expect(h.ordersRead).toBe(0);
  });

  it('sem saldo gravado: refaz a partir dos pedidos e grava', async () => {
    h.orders = [{ status: 'paid', shippingCents: 1200 }, { status: 'cancelled', shippingCents: 800 }];
    const r = await readShippingLedger();
    expect(r).toMatchObject({ collectedCents: 1200, spentCents: 0, balanceCents: 1200 });
    expect(h.ledger).toMatchObject({ collectedCents: 1200, spentCents: 0 });
  });
});
