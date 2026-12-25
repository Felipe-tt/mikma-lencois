import { describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));

import { apiReq, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

/**
 * O Next decodifica %2F no parâmetro da rota: /api/orders/ord_x%2Finterno%2Fcustos
 * chega como "ord_x/interno/custos", e .doc() aponta para a subcoleção. Toda
 * rota dinâmica que usa o parâmetro como id de documento responde 400 antes
 * de ler ou gravar. As de fora desta lista já validam o formato do jeito
 * delas (token, uid, código do cartão) ou respondem 404 (produtos).
 */
const routes = import.meta.glob<Record<string, unknown>>('../**/route.ts');
const PROPRIA = [
  '/cart/shared/',
  '/user/cards/',
  '/clientes/[uid]/',
  '/preco/[id]/',
  '/restock-request/',
  '/v1/[...path]/',
  '/products/[id]/route.ts',
  '/shipping-estimate/',
];
const dinamicas = Object.keys(routes).filter(p => p.includes('[') && !PROPRIA.some(s => p.includes(s)));
const METHODS = ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'];
const BAD = 'ord_x/interno/custos';

describe('id de documento vindo da URL', () => {
  it('encontra as rotas', () => {
    expect(dinamicas.length).toBeGreaterThan(30);
  });

  for (const path of dinamicas) {
    it(`${path}: id com "/" dá 400 sem tocar no banco`, async () => {
      resetDb();
      seed('orders/ord_x', { userId: 'admin1', status: 'paid' });
      seed('orders/ord_x/interno/custos', { userId: 'admin1', status: 'paid', segredo: 1 });
      const mod = await routes[path]();
      const handlers = METHODS.filter(m => typeof mod[m] === 'function');
      expect(handlers.length).toBeGreaterThan(0);
      for (const m of handlers) {
        const handler = mod[m] as (req: unknown, ctx: unknown) => Promise<Response>;
        const params = Promise.resolve({ orderId: BAD, id: BAD, returnId: BAD, code: BAD });
        const res = await handler(
          apiReq(`/api/x/${encodeURIComponent(BAD)}`, {
            method: m,
            token: 'admin',
            body: m === 'GET' ? undefined : {},
          }),
          { params },
        );
        expect(res.status, `${m} ${path}`).toBe(400);
      }
      expect(read('orders/ord_x/interno/custos')).toEqual({ userId: 'admin1', status: 'paid', segredo: 1 });
    });
  }
});
