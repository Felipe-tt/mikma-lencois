import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/admin', () => ({
  adminDb: { collection: (name: string) => ({ doc: (id: string) => ({ path: `${name}/${id}` }) }) },
}));

const { prepareReservationRelease } = await import('./releaseReservation');

function fakeTx(existing: string[]) {
  const updates: Array<{ path: string; data: Record<string, unknown> }> = [];
  const tx = {
    getAll: vi.fn(async (...refs: Array<{ path: string }>) => refs.map(r => ({ exists: existing.includes(r.path) }))),
    update: vi.fn((ref: { path: string }, data: Record<string, unknown>) => {
      updates.push({ path: ref.path, data });
    }),
  };
  return { tx, updates };
}

describe('prepareReservationRelease', () => {
  it('lê antes e só escreve quando chamada, somando a fronha trocada e pulando SKU sem estoque', async () => {
    const { tx, updates } = fakeTx(['inventory/jogo_1', 'inventory/fronha_2']);
    const release = await prepareReservationRelease(tx as never, [
      { productId: 'jogo', sku: 'jogo_1', quantity: 2, swapSku: 'fronha_2', swapQtyPerUnit: 2 },
      { productId: 'x', sku: 'sumiu_1', quantity: 1 },
    ]);
    expect(tx.getAll).toHaveBeenCalledTimes(1);
    expect(updates).toHaveLength(0);
    release();
    expect(updates.map(u => u.path)).toEqual(['inventory/jogo_1', 'inventory/fronha_2']);
    expect(updates.map(u => (u.data.reserved as { operand?: number }).operand)).toEqual([-2, -4]);
  });

  it('pedido sem itens não lê nem escreve', async () => {
    const { tx, updates } = fakeTx([]);
    (await prepareReservationRelease(tx as never, undefined))();
    expect(tx.getAll).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
  });
});
