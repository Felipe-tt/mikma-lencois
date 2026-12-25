import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
const { fixReservedIfUnchanged, listPendingOrderItems, restockReturnedPackage } = await import('./repository.server');

const ID = 'ord_00000000abcd1234';
const items = [{ sku: 'lencol1_casal', productId: 'lencol1', quantity: 2 }];

describe('inventory/repository.server', () => {
  beforeEach(() => resetDb());

  it('auditoria: corrige a reserva só se ainda for a que foi lida', async () => {
    seed('inventory/lencol1_casal', { productId: 'lencol1', reserved: 5, quantity: 9 });
    const m = { sku: 'lencol1_casal', currentReserved: 4, expectedReserved: 2 };
    expect(await fixReservedIfUnchanged(m, 'agora', 'Auditoria')).toBe(false);
    expect(read('inventory/lencol1_casal')!.reserved).toBe(5);
    expect(await fixReservedIfUnchanged({ ...m, currentReserved: 5 }, 'agora', 'Auditoria')).toEqual({
      productId: 'lencol1',
    });
    expect(read('inventory/lencol1_casal')!.reserved).toBe(2);
    expect(read('inventory/lencol1_casal')!.quantity).toBe(9);
  });

  it('pendentes: só os itens dos pedidos aguardando pagamento', async () => {
    seed(`orders/${ID}`, { status: 'pending_payment', items });
    seed('orders/ord_1111111111111111', { status: 'paid', items });
    const snap = await listPendingOrderItems();
    expect(snap.docs.map(d => d.id)).toEqual([ID]);
  });

  it('pacote de volta: devolve as peças uma vez só', async () => {
    seed(`orders/${ID}`, { status: 'cancelled', restockPending: true, items });
    seed('inventory/lencol1_casal', { quantity: 3, reserved: 0, history: [] });
    expect(await restockReturnedPackage(ID, 'Equipe', '2026-01-01T00:00:00.000Z')).toEqual(items);
    expect(read('inventory/lencol1_casal')!.quantity).toBe(5);
    expect(read(`orders/${ID}`)!.restockPending).toBe(false);
    await expect(restockReturnedPackage(ID, 'Equipe', 'x')).rejects.toThrow('NOTHING_PENDING');
    expect(read('inventory/lencol1_casal')!.quantity).toBe(5);
  });
});
