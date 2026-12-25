import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Banco de mentira com o que merge-guest usa no caminho do mesmo e-mail:
 * perfis, pedidos do convidado e o batch que move os pedidos.
 */
const db = vi.hoisted(() => ({
  users: {} as Record<string, Record<string, unknown>>,
  orders: {} as Record<string, Record<string, unknown>>,
  updates: [] as Array<{ id: string; data: Record<string, unknown> }>,
  sets: [] as Array<{ col: string; id: string; data: Record<string, unknown> }>,
  carts: {} as Record<string, Record<string, unknown>>,
  inventory: {} as Record<string, Record<string, unknown>>,
}));

vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => 0 }));
vi.mock('@/lib/orders/couponUsage', () => ({ ORDER_CPF_FIELD: 'cpfHash', moveCouponUsage: vi.fn(async () => {}) }));
// Dono do CPF (lib/orders/cpfOwner.ts): testado à parte; aqui só a decisão.
const cpfInOtherAccount = vi.fn(async (_cpf: string, _uid: string) => false);
const moveCpfOwner = vi.fn(async (_h: string, _from: string, _to: string) => {});
vi.mock('@/lib/orders/cpfOwner', () => ({ cpfInOtherAccount, moveCpfOwner }));
vi.mock('@/lib/firebase/admin', () => {
  const tokens: Record<string, unknown> = {
    conta: { uid: 'conta', email: 'ana@exemplo.com', email_verified: true, firebase: { sign_in_provider: 'password' } },
    'convidado-token-aaaaaaaaaaaaaaa': { uid: 'convidado', firebase: { sign_in_provider: 'anonymous' } },
  };
  const query = (name: string, filters: Array<[string, unknown]> = []) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    limit: () => query(name, filters),
    get: async () => {
      const uid = filters.find(([f]) => f === 'userId')?.[1];
      const docs =
        name === 'orders'
          ? Object.entries(db.orders)
              .filter(([, o]) => o.userId === uid)
              .map(([id, o]) => ({ ref: { id }, get: (k: string) => o[k] }))
          : [];
      return { docs, empty: docs.length === 0, size: docs.length };
    },
    doc: (id: string) => ({
      col: name,
      id,
      get: async () => ({ data: () => (name === 'users' ? db.users[id] : undefined) }),
    }),
  });
  return {
    adminAuth: {
      verifyIdToken: async (t: string) => tokens[t],
      deleteUser: async () => {},
    },
    adminDb: {
      collection: (name: string) => query(name),
      runTransaction: async (fn: (tx: unknown) => Promise<void>) =>
        fn({
          get: async (ref: { col: string; id: string }) => ({
            data: () =>
              (
                ({ users: db.users, carts: db.carts, inventory: db.inventory }) as Record<
                  string,
                  Record<string, Record<string, unknown>>
                >
              )[ref.col]?.[ref.id],
          }),
          set: (ref: { col: string; id: string }, data: Record<string, unknown>) => {
            db.sets.push({ col: ref.col, id: ref.id, data });
          },
          delete: () => {},
        }),
      batch: () => ({
        update: (ref: { id: string }, data: Record<string, unknown>) => {
          db.updates.push({ id: ref.id, data });
        },
        delete: () => {},
        commit: async () => {},
      }),
    },
  };
});

const { POST } = await import('./route');
const { cpfBlindIndex, readPii } = await import('@/lib/platform/piiCrypto');

const merge = () =>
  POST(
    new NextRequest('http://localhost/api/auth/merge-guest', {
      method: 'POST',
      headers: { authorization: 'Bearer conta', 'content-type': 'application/json' },
      body: JSON.stringify({ guestToken: 'convidado-token-aaaaaaaaaaaaaaa' }),
    }),
  );

describe('merge-guest: CPF do convidado nos pedidos', () => {
  beforeEach(() => {
    vi.stubEnv('PII_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'));
    db.updates = [];
    db.sets = [];
    db.users = {
      convidado: { email: 'ana@exemplo.com', cpf: '52998224725' },
      conta: { email: 'ana@exemplo.com' },
    };
    db.orders = { p1: { userId: 'convidado', status: 'paid' } };
  });

  it('pedido passa para a conta levando o HMAC do CPF do convidado', async () => {
    const res = await merge();
    expect(res.status).toBe(200);
    expect(db.updates).toEqual([
      { id: 'p1', data: { userId: 'conta', mergedFromGuest: 'convidado', cpfHash: cpfBlindIndex('52998224725') } },
    ]);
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

describe('merge-guest: CPF do convidado na conta', () => {
  const accountSets = () => db.sets.filter(x => x.col === 'users' && x.id === 'conta');

  beforeEach(() => {
    vi.stubEnv('PII_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'));
    db.updates = [];
    db.sets = [];
    db.orders = { p1: { userId: 'convidado', status: 'paid' } };
  });

  it('conta sem CPF fica com o do convidado, criptografado e com cpfHash', async () => {
    db.users = { convidado: { email: 'ana@exemplo.com', cpf: '52998224725' }, conta: { email: 'ana@exemplo.com' } };
    await merge();
    const [set] = accountSets();
    expect(set.data.cpfHash).toBe(cpfBlindIndex('52998224725'));
    expect(readPii(set.data).cpf).toBe('52998224725');
    expect(JSON.stringify(set.data)).not.toContain('52998224725');
  });

  it('CPF do convidado que já é de outra conta com compra paga: não entra na conta', async () => {
    db.users = { convidado: { email: 'ana@exemplo.com', cpf: '52998224725' }, conta: { email: 'ana@exemplo.com' } };
    cpfInOtherAccount.mockResolvedValueOnce(true);
    await merge();
    expect(cpfInOtherAccount).toHaveBeenCalledWith('52998224725', 'conta');
    expect(accountSets()).toEqual([]);
  });

  it('convidado dono do CPF: a dona passa a ser a conta', async () => {
    db.users = { convidado: { email: 'ana@exemplo.com', cpf: '52998224725' }, conta: { email: 'ana@exemplo.com' } };
    moveCpfOwner.mockClear();
    await merge();
    expect(moveCpfOwner).toHaveBeenCalledWith(cpfBlindIndex('52998224725'), 'convidado', 'conta');
  });

  it('conta com outro CPF fica com o dela', async () => {
    db.users = {
      convidado: { email: 'ana@exemplo.com', cpf: '52998224725' },
      conta: { email: 'ana@exemplo.com', cpf: '11144477735' },
    };
    await merge();
    expect(accountSets()).toEqual([]);
  });

  it('CPF inválido do convidado não passa', async () => {
    db.users = { convidado: { email: 'ana@exemplo.com', cpf: '11111111111' }, conta: { email: 'ana@exemplo.com' } };
    await merge();
    expect(accountSets()).toEqual([]);
  });

  it('e-mail diferente (computador compartilhado): não passa o CPF', async () => {
    db.users = { convidado: { email: 'outra@exemplo.com', cpf: '52998224725' }, conta: { email: 'ana@exemplo.com' } };
    await merge();
    expect(accountSets()).toEqual([]);
  });
});

describe('merge-guest: carrinho do convidado somado ao da conta', () => {
  const item = (sku: string, quantity: number) => ({
    productId: 'p',
    sku,
    quantity,
    productName: 'Lençol',
    unitPrice: 100,
    image: '',
  });
  const accountCart = () =>
    db.sets.find(x => x.col === 'carts' && x.id === 'conta')?.data.items as Array<{ sku: string; quantity: number }>;

  beforeEach(() => {
    db.updates = [];
    db.sets = [];
    db.orders = {};
    db.users = { convidado: { email: 'ana@exemplo.com' }, conta: { email: 'ana@exemplo.com' } };
    db.inventory = {};
  });

  it('a soma para no estoque livre da variação', async () => {
    db.inventory = { p_a: { quantity: 5, reserved: 1 } };
    db.carts = { conta: { items: [item('p_a', 3)] }, convidado: { items: [item('p_a', 3)] } };
    await merge();
    expect(accountCart()).toEqual([expect.objectContaining({ sku: 'p_a', quantity: 4 })]);
  });

  it('com estoque de sobra, soma normalmente', async () => {
    db.inventory = { p_a: { quantity: 20, reserved: 0 } };
    db.carts = { conta: { items: [item('p_a', 2)] }, convidado: { items: [item('p_a', 3)] } };
    await merge();
    expect(accountCart()[0].quantity).toBe(5);
  });

  it('nunca passa do teto do carrinho (senão o checkout recusa o carrinho inteiro)', async () => {
    db.inventory = { p_a: { quantity: 500, reserved: 0 } };
    db.carts = { conta: { items: [item('p_a', 40)] }, convidado: { items: [item('p_a', 40)] } };
    await merge();
    expect(accountCart()[0].quantity).toBe(50);
  });

  it('sem estoque, fica a maior das duas linhas (o carrinho avisa)', async () => {
    db.carts = { conta: { items: [item('p_a', 2)] }, convidado: { items: [item('p_a', 3)] } };
    await merge();
    expect(accountCart()[0].quantity).toBe(3);
  });

  it('linhas além do teto do carrinho ficam de fora', async () => {
    db.carts = {
      conta: { items: Array.from({ length: 30 }, (_, i) => item(`p_c${i}`, 1)) },
      convidado: { items: Array.from({ length: 30 }, (_, i) => item(`p_g${i}`, 1)) },
    };
    await merge();
    expect(accountCart()).toHaveLength(40);
  });
});
