import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
const {
  getTrackingCacheSnap,
  lockUberDispatch,
  markPickedUp,
  releaseUberDispatchLock,
  returnOrderToDispatchQueue,
  saveTrackingCache,
} = await import('./repository.server');

const ID = 'ord_00000000abcd1234';

describe('shipping/repository.server', () => {
  beforeEach(() => resetDb());

  it('retirada: só pedido esperando envio vira entregue', async () => {
    seed(`orders/${ID}`, { status: 'shipped' });
    expect(await markPickedUp(ID, false)).toBe('despachado');
    seed(`orders/${ID}`, { status: 'paid' });
    expect(await markPickedUp(ID, false)).toBe(true);
    expect(read(`orders/${ID}`)).toMatchObject({ status: 'delivered', delivery: { carrier: 'pickup' } });
  });

  it('trava do despacho Uber: segundo toque não chama outra corrida', async () => {
    seed(`orders/${ID}`, { status: 'paid' });
    expect(await lockUberDispatch(ID, 60_000)).toBe(1);
    expect(await lockUberDispatch(ID, 60_000)).toBe(0);
    await releaseUberDispatchLock(ID, true);
    expect(read(`orders/${ID}`)!.delivery).toEqual({ uberAttempts: 2 });
    expect(await lockUberDispatch(ID, 60_000)).toBe(2);
  });

  it('entrega cancelada: volta para a fila com a transportadora escolhida', async () => {
    seed(`orders/${ID}`, { status: 'shipped', delivery: { uberDirectDeliveryId: 'del_1', uberAttempts: 1 } });
    const ok = await returnOrderToDispatchQueue({
      orderId: ID,
      uberDirectDeliveryId: 'del_1',
      selectedCarrier: 'uber_direct',
      note: 'Entrega cancelada',
    });
    expect(ok).toBe(true);
    expect(read(`orders/${ID}`)).toMatchObject({
      status: 'preparing',
      delivery: { carrier: 'uber_direct', uberDirectDeliveryId: null, uberAttempts: 2 },
    });
    // Já voltou: de novo não muda nada.
    seed(`orders/${ID}`, { status: 'delivered' });
    expect(
      await returnOrderToDispatchQueue({
        orderId: ID,
        uberDirectDeliveryId: undefined,
        selectedCarrier: null,
        note: '',
      }),
    ).toBe(false);
  });

  it('cache do rastreio', async () => {
    await saveTrackingCache('AA123456789BR', { updatedAt: 'agora' });
    expect((await getTrackingCacheSnap('AA123456789BR')).data()).toEqual({ updatedAt: 'agora' });
  });
});
