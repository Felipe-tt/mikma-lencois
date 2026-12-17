import { describe, expect, it, vi } from 'vitest';

/** O caixa de frete refeito junta o pedido e os custos internos dele. */
const saved = vi.hoisted(() => ({ ledger: null as Record<string, unknown> | null }));
const doc = (id: string, data: Record<string, unknown>, parent?: { id: string; parentCol: string }) => ({
  id, data: () => data,
  ref: { parent: { parent: parent ? { id: parent.id, parent: { id: parent.parentCol } } : null } },
});
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TS', increment: (n: number) => n } }));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: (name: string) => ({
      select: () => ({ get: async () => ({ docs: name === 'orders' ? [
        // Novo: custo só nos custos internos.
        doc('novo', { status: 'delivered', shippingCents: 2000, delivery: { carrier: 'correios_pac' } }),
        // Antigo: custo no pedido.
        doc('antigo', { status: 'delivered', shippingCents: 1000, delivery: { carrier: 'correios_pac', shippingCostCents: 900 } }),
      ] : [] }) }),
      doc: () => ({ set: async (data: Record<string, unknown>) => { saved.ledger = data; } }),
    }),
    collectionGroup: () => ({ get: async () => ({ docs: [
      doc('custos', { realPriceCents: 1800, shippingCostCents: 1800 }, { id: 'novo', parentCol: 'orders' }),
      // Custos de pedido apagado não contam.
      doc('custos', { shippingCostCents: 5000 }, { id: 'apagado', parentCol: 'orders' }),
    ] }) }),
  },
}));

const { recomputeShippingLedger } = await import('./shipping-ledger');

describe('recomputeShippingLedger com custos internos', () => {
  it('soma o custo do documento de custos e o legado do pedido', async () => {
    const r = await recomputeShippingLedger();
    expect(r).toMatchObject({ collectedCents: 3000, spentCents: 2700, balanceCents: 300 });
    expect(saved.ledger).toMatchObject({ collectedCents: 3000, spentCents: 2700 });
  });
});
