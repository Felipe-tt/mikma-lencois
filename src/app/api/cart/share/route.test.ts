import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => ({
  ...(await import('@/app/api/__tests__/fakeFirestore')).firestoreModule,
  // Classe: o método fica no protótipo e o fake (structuredClone) guarda só { ms }.
  Timestamp: class {
    constructor(public ms: number) {}
    static fromMillis(ms: number) {
      return new this(ms);
    }
    toMillis() {
      return this.ms;
    }
  },
}));
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));

import { apiReq, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';
const { POST, PATCH, DELETE } = await import('./route');

const call = (fn: typeof POST, method: string, token: string | null = 'cliente') =>
  fn(apiReq('/api/cart/share', { method, token }));
const old = { ms: 1 };

describe('/api/cart/share', () => {
  beforeEach(() => {
    resetDb();
    seed('users/cliente1', { name: 'Maria Silva' });
    seed('sharedCarts/tokDela', { uid: 'cliente2', expiresAt: old });
  });

  it('sem login: 401', async () => {
    expect((await call(PATCH, 'PATCH', null)).status).toBe(401);
    expect((await call(DELETE, 'DELETE', null)).status).toBe(401);
  });

  it('PATCH renova o próprio link', async () => {
    seed('carts/cliente1', { share: { token: 'tokMeu', expiresAt: old } });
    seed('sharedCarts/tokMeu', { uid: 'cliente1', expiresAt: old });
    expect((await call(PATCH, 'PATCH')).status).toBe(200);
    expect((read('sharedCarts/tokMeu')!.expiresAt as { ms: number }).ms).toBeGreaterThan(Date.now());
  });

  it('PATCH com o token do link de outra pessoa no próprio carrinho: 404 e o link dela fica igual', async () => {
    seed('carts/cliente1', { share: { token: 'tokDela', expiresAt: old } });
    expect((await call(PATCH, 'PATCH')).status).toBe(404);
    expect(read('sharedCarts/tokDela')).toEqual({ uid: 'cliente2', expiresAt: old });
  });

  it('PATCH com link que não existe mais: 404, não recria', async () => {
    seed('carts/cliente1', { share: { token: 'sumiu', expiresAt: old } });
    expect((await call(PATCH, 'PATCH')).status).toBe(404);
    expect(read('sharedCarts/sumiu')).toBeUndefined();
  });

  it('DELETE apaga o próprio link e não o de outra pessoa', async () => {
    seed('carts/cliente1', { share: { token: 'tokMeu' } });
    seed('sharedCarts/tokMeu', { uid: 'cliente1' });
    expect((await call(DELETE, 'DELETE')).status).toBe(200);
    expect(read('sharedCarts/tokMeu')).toBeUndefined();
    expect(read('carts/cliente1')?.share).toBeUndefined();

    seed('carts/cliente1', { share: { token: 'tokDela' } });
    expect((await call(DELETE, 'DELETE')).status).toBe(200);
    expect(read('sharedCarts/tokDela')).toEqual({ uid: 'cliente2', expiresAt: old });
    expect(read('carts/cliente1')?.share).toBeUndefined();
  });

  it('POST troca o próprio link, mas não apaga o de outra pessoa', async () => {
    seed('carts/cliente1', { share: { token: 'tokDela' } });
    const res = await call(POST, 'POST');
    expect(res.status).toBe(200);
    const { token } = await res.json();
    expect(read(`sharedCarts/${token}`)?.uid).toBe('cliente1');
    expect(read('sharedCarts/tokDela')).toEqual({ uid: 'cliente2', expiresAt: old });

    const res2 = await call(POST, 'POST');
    const { token: novo } = await res2.json();
    expect(read(`sharedCarts/${token}`)).toBeUndefined();
    expect(read(`sharedCarts/${novo}`)?.uid).toBe('cliente1');
  });
});
