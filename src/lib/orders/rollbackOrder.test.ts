import { beforeEach, describe, expect, it, vi } from 'vitest';

const order: { data: Record<string, unknown> | null } = { data: null };
const steps: string[] = [];

vi.mock('next/cache', () => ({
  revalidateTag: (tag: string) => {
    steps.push(`tag:${tag}`);
  },
}));
vi.mock('@/lib/orders/couponUsage', () => ({
  releaseCouponUse: async () => {
    steps.push('cupom');
  },
}));
vi.mock('@/lib/orders/releaseReservation', () => ({
  prepareReservationRelease: async () => () => {
    steps.push('release');
  },
}));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: () => ({
      doc: (id: string) => ({ id, collection: () => ({ doc: (sub: string) => ({ id: `${id}/${sub}` }) }) }),
    }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        get: async () => ({ exists: !!order.data, data: () => order.data }),
        delete: (ref: { id: string }) => {
          steps.push(ref.id.includes('/') ? 'delete-custos' : 'delete');
        },
      };
      const r = await fn(tx);
      steps.push('commit');
      return r;
    },
  },
}));

const { rollbackUnpaidOrder } = await import('./rollbackOrder');

describe('rollbackUnpaidOrder', () => {
  beforeEach(() => {
    steps.length = 0;
  });

  it('limpa o cache da página dos produtos depois de devolver a reserva', async () => {
    order.data = { status: 'pending_payment', userId: 'u1', items: [{ productId: 'p1', sku: 'p1_a', quantity: 1 }] };
    expect(await rollbackUnpaidOrder('o1')).toBe(true);
    // Os custos internos (orders/{id}/interno/custos) saem junto com o pedido.
    expect(steps).toEqual(['delete', 'delete-custos', 'release', 'commit', 'tag:produto-p1', 'cupom']);
  });

  it('pedido que já não está pendente não mexe no cache', async () => {
    order.data = { status: 'paid', items: [{ productId: 'p1', sku: 'p1_a', quantity: 1 }] };
    expect(await rollbackUnpaidOrder('o1')).toBe(false);
    expect(steps.some(s => s.startsWith('tag:'))).toBe(false);
  });
});
