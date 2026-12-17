import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * Banco de mentira com o que merge-guest usa no caminho do mesmo e-mail:
 * perfis, pedidos do convidado e o batch que move os pedidos.
 */
const db = vi.hoisted(() => ({
  users: {} as Record<string, Record<string, unknown>>,
  orders: {} as Record<string, Record<string, unknown>>,
  updates: [] as { id: string; data: Record<string, unknown> }[],
}));

vi.mock('@/lib/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => 0 }));
vi.mock('@/lib/orders/couponUsage', () => ({ ORDER_CPF_FIELD: 'cpfHash', moveCouponUsage: vi.fn(async () => {}) }));
vi.mock('@/lib/firebase/admin', () => {
  const tokens: Record<string, unknown> = {
    conta: { uid: 'conta', email: 'ana@exemplo.com', email_verified: true, firebase: { sign_in_provider: 'password' } },
    'convidado-token-aaaaaaaaaaaaaaa': { uid: 'convidado', firebase: { sign_in_provider: 'anonymous' } },
  };
  const query = (name: string, filters: [string, unknown][] = []) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    limit: () => query(name, filters),
    get: async () => {
      const uid = filters.find(([f]) => f === 'userId')?.[1];
      const docs = name === 'orders'
        ? Object.entries(db.orders).filter(([, o]) => o.userId === uid).map(([id, o]) => ({ ref: { id }, get: (k: string) => o[k] }))
        : [];
      return { docs, empty: docs.length === 0, size: docs.length };
    },
    doc: (id: string) => ({ id, get: async () => ({ data: () => (name === 'users' ? db.users[id] : undefined) }) }),
  });
  return {
    adminAuth: {
      verifyIdToken: async (t: string) => tokens[t],
      deleteUser: async () => {},
    },
    adminDb: {
      collection: (name: string) => query(name),
      runTransaction: async (fn: (tx: unknown) => Promise<void>) => fn({
        get: async () => ({ data: () => undefined }),
        set: () => {}, delete: () => {},
      }),
      batch: () => ({
        update: (ref: { id: string }, data: Record<string, unknown>) => { db.updates.push({ id: ref.id, data }); },
        delete: () => {},
        commit: async () => {},
      }),
    },
  };
});

const { POST } = await import('./route');
const { cpfBlindIndex } = await import('@/lib/piiCrypto');

const merge = () => POST(new NextRequest('http://localhost/api/auth/merge-guest', {
  method: 'POST',
  headers: { authorization: 'Bearer conta', 'content-type': 'application/json' },
  body: JSON.stringify({ guestToken: 'convidado-token-aaaaaaaaaaaaaaa' }),
}));

describe('merge-guest: CPF do convidado nos pedidos', () => {
  beforeEach(() => {
    vi.stubEnv('PII_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'));
    db.updates = [];
    db.users = {
      convidado: { email: 'ana@exemplo.com', cpf: '52998224725' },
      conta: { email: 'ana@exemplo.com' },
    };
    db.orders = { p1: { userId: 'convidado', status: 'paid' } };
  });

  it('pedido passa para a conta levando o HMAC do CPF do convidado', async () => {
    const res = await merge();
    expect(res.status).toBe(200);
    expect(db.updates).toEqual([{ id: 'p1', data: { userId: 'conta', mergedFromGuest: 'convidado', cpfHash: cpfBlindIndex('52998224725') } }]);
  });

  it('convidado com o CPF já em HMAC no perfil usa o mesmo valor', async () => {
    db.users.convidado = { email: 'ana@exemplo.com', cpfHash: 'hash-do-perfil' };
    await merge();
    expect(db.updates[0].data.cpfHash).toBe('hash-do-perfil');
  });

  it('convidado sem CPF: pedido passa sem o campo', async () => {
    db.users.convidado = { email: 'ana@exemplo.com' };
    await merge();
    expect(db.updates[0].data).toEqual({ userId: 'conta', mergedFromGuest: 'convidado' });
  });
});
