import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
const { clearReversa, createReturnIfUnchanged, listReturnsOfOrder, lockReversa, releaseReversaLock, saveReversa } =
  await import('./repository.server');

const ORDER = 'ord_00000000abcd1234';

describe('returns/repository.server', () => {
  beforeEach(() => resetDb());

  it('troca nova: cria só se o pedido ainda tem as mesmas trocas', async () => {
    const before = await listReturnsOfOrder(ORDER);
    const id = await createReturnIfUnchanged(ORDER, before.size, { orderId: ORDER, status: 'solicitada' });
    expect(id).toBeTruthy();
    expect(read(`returns/${id}`)).toMatchObject({ orderId: ORDER, status: 'solicitada' });
    // Segundo envio com a contagem antiga: outra troca entrou antes.
    expect(await createReturnIfUnchanged(ORDER, before.size, { orderId: ORDER })).toBeNull();
  });

  it('código de devolução: trava, grava, solta e cancela', async () => {
    seed('returns/t1', { status: 'aprovada', avisos: { codigo: 'x' } });
    expect(await lockReversa('t1')).toBe('ok');
    expect(await lockReversa('t1')).toBe('gerando');
    await releaseReversaLock('t1');
    expect(read('returns/t1')).not.toHaveProperty('reversaLock');
    expect(await lockReversa('t1')).toBe('ok');
    await saveReversa('t1', { id: 'pp1', codigoObjeto: 'LR1', validade: 'v', createdAt: 'c' } as never);
    expect(read('returns/t1')).toMatchObject({ reversa: { id: 'pp1' } });
    expect(read('returns/t1')).not.toHaveProperty('reversaLock');
    expect(await lockReversa('t1')).toBe('existe');
    await clearReversa('t1');
    expect(read('returns/t1')).not.toHaveProperty('reversa');
    expect(read('returns/t1')!.avisos).toEqual({});
  });
});
