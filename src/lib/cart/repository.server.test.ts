import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
const {
  applySharedCartChange,
  createSharedCartLink,
  deleteSharedCartLink,
  getSharedCartLinkSnap,
  mergeGuestCart,
  markSharedCartOwnerOnline,
  renewSharedCartLink,
} = await import('./repository.server');

const TOKEN = 'tok1234567890abcdefghi';
// O repositório só grava a data: um número basta no banco falso.
const at = (ms: number) => ms as unknown as FirebaseFirestore.Timestamp;

describe('cart/repository.server', () => {
  beforeEach(() => resetDb());

  it('link do carrinho: cria, renova, marca online e desliga', async () => {
    seed('carts/u1', { items: [] });
    const expiresAt = at(Date.now() + 86_400_000);
    await createSharedCartLink({ uid: 'u1', token: TOKEN, expiresAt, ownerName: 'Ana' });
    expect((await getSharedCartLinkSnap(TOKEN)).data()?.uid).toBe('u1');
    expect(read('carts/u1')!.share).toMatchObject({ token: TOKEN, ownerName: 'Ana' });

    expect(await renewSharedCartLink('u1', expiresAt)).toBe(true);
    expect(await markSharedCartOwnerOnline('u1')).toBe(true);
    expect((read('carts/u1')!.share as { viewers: { owner: unknown } }).viewers.owner).toMatchObject({
      name: 'Ana',
      owner: true,
    });

    await deleteSharedCartLink('u1');
    expect(read(`sharedCarts/${TOKEN}`)).toBeUndefined();
    expect(read('carts/u1')!.share).toBeUndefined();
    expect(await renewSharedCartLink('u1', expiresAt)).toBe(false);
    expect(await markSharedCartOwnerOnline('u1')).toBe(false);
  });

  it('entrar na conta leva o cupom do visitante, sem trocar o que a conta tinha', async () => {
    const items = [{ sku: 's1', quantity: 1 }];
    seed('carts/visita', { items, couponCode: 'NATAL10' });
    seed('carts/u1', { items: [] });
    await mergeGuestCart('visita', 'u1');
    expect(read('carts/u1')).toMatchObject({ couponCode: 'NATAL10', items });
    expect(read('carts/visita')).toBeUndefined();

    seed('carts/visita', { items, couponCode: 'OUTRO5' });
    await mergeGuestCart('visita', 'u1');
    expect(read('carts/u1')!.couponCode).toBe('NATAL10');

    seed('carts/visita', { items });
    seed('carts/u2', { items: [] });
    await mergeGuestCart('visita', 'u2');
    expect(read('carts/u2')).not.toHaveProperty('couponCode');
  });

  it('link de outra pessoa no carrinho: não é renovado nem apagado', async () => {
    seed(`sharedCarts/${TOKEN}`, { uid: 'outra' });
    seed('carts/u1', { share: { token: TOKEN } });
    expect(await renewSharedCartLink('u1', at(Date.now()))).toBe(false);
    await deleteSharedCartLink('u1');
    expect(read(`sharedCarts/${TOKEN}`)).toEqual({ uid: 'outra' });
  });

  it('quem abriu o link: mensagem entra no chat; link trocado recusa', async () => {
    seed('carts/u1', { items: [], share: { token: TOKEN, ownerName: 'Ana' } });
    const msg = { op: 'msg' as const, text: 'oi' };
    expect(
      await applySharedCartChange({
        token: TOKEN,
        ownerUid: 'u1',
        member: null,
        who: 'Bia',
        viewer: undefined,
        change: msg,
      }),
    ).toEqual({ ok: true });
    expect((read('carts/u1')!.share as { chat: unknown }).chat).toEqual([
      expect.objectContaining({ by: 'Bia', text: 'oi' }),
    ]);
    expect(
      await applySharedCartChange({
        token: 'outro',
        ownerUid: 'u1',
        member: null,
        who: 'Bia',
        viewer: undefined,
        change: msg,
      }),
    ).toEqual({ error: 'Esse link expirou ou foi desligado.' });
  });
});
