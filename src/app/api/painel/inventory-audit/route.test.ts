import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Order {
  id: string;
  items: Array<{ productId: string; sku: string; quantity: number }>;
}
const state = vi.hoisted(() => ({
  reserved: 0,
  pending: [] as Order[],
  reads: 0,
  /** Roda logo depois da primeira leitura (estoque ou pedidos): um pedido entrando entre as duas. */
  betweenReads: null as null | (() => void),
}));

vi.mock('@/lib/platform/security', () => ({
  verifyAuth: async () => ({ ok: true, decoded: { uid: 'seller1' } }),
  limitPerMinute: async () => null,
}));
vi.mock('firebase-admin/firestore', () => ({
  FieldValue: { serverTimestamp: () => 'ts', arrayUnion: (...v: unknown[]) => v },
}));
vi.mock('@/lib/firebase/admin', () => {
  const invDoc = () => ({ productId: 'p1', reserved: state.reserved });
  const afterRead = <T>(result: T): T => {
    if (++state.reads === 1) state.betweenReads?.();
    return result;
  };
  const ref = { id: 'p1_v1' };
  const collection = (name: string) => {
    if (name === 'inventory') {
      const inv = {
        select: () => inv,
        get: async () => {
          const reserved = state.reserved;
          return afterRead({ size: 1, docs: [{ id: 'p1_v1', data: () => ({ productId: 'p1', reserved }) }] });
        },
        doc: () => ref,
      };
      return inv;
    }
    const q = {
      where: () => q,
      select: () => q,
      orderBy: () => q,
      get: async () => {
        const docs = state.pending.map(o => ({ id: o.id, data: () => ({ items: o.items }) }));
        return afterRead({ size: docs.length, docs });
      },
    };
    return q;
  };
  return {
    adminDb: {
      collection,
      runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          get: async () => ({ exists: true, data: invDoc }),
          update: (_ref: unknown, data: { reserved: number }) => {
            state.reserved = data.reserved;
          },
        }),
    },
  };
});

const { POST } = await import('./route');
const item = { productId: 'p1', sku: 'p1_v1', quantity: 1 };

describe('auditoria de estoque: correção da reserva', () => {
  beforeEach(() => {
    state.reserved = 0;
    state.pending = [];
    state.reads = 0;
    state.betweenReads = null;
  });

  it('corrige reserva presa de pedido que já não está pendente', async () => {
    state.reserved = 2;
    state.pending = [{ id: 'o1', items: [item] }];
    await POST(new NextRequest('https://x/api/painel/inventory-audit', { method: 'POST' }));
    expect(state.reserved).toBe(1);
  });

  it('não apaga a reserva de um pedido criado durante a auditoria', async () => {
    state.reserved = 1;
    state.pending = [{ id: 'o1', items: [item] }];
    state.betweenReads = () => {
      // Pedido novo reservou a última peça entre as leituras.
      state.reserved = 2;
      state.pending = [...state.pending, { id: 'o2', items: [item] }];
    };
    await POST(new NextRequest('https://x/api/painel/inventory-audit', { method: 'POST' }));
    expect(state.reserved).toBe(2);
  });
});
