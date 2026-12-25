import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Banco de mentira só com o que customerHasPaidOrder consulta: pedidos por
 * userId+status e perfis por id ou pelo CPF em claro (sem chave de PII).
 */
const db = vi.hoisted(() => ({
  users: {} as Record<string, { cpf?: string }>,
  paid: new Set<string>(),
  /** Pedidos com o CPF (HMAC) gravado neles: { cpfHash, status }. */
  ordersByCpf: [] as Array<{ cpfHash: string; status: string }>,
}));
vi.mock('@/lib/firebase/admin', () => {
  const query = (name: string, filters: Array<[string, unknown]> = [], max = Infinity): unknown => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]], max),
    limit: (n: number) => query(name, filters, n),
    get: async () => {
      if (name === 'orders' && filters.some(([f]) => f === 'cpfHash')) {
        const hash = filters.find(([f]) => f === 'cpfHash')?.[1];
        const status = filters.find(([f]) => f === 'status')?.[1] as string[] | undefined;
        return {
          docs: db.ordersByCpf
            .filter(o => o.cpfHash === hash && (!status || status.includes(o.status)))
            .slice(0, max)
            .map(o => ({ get: (k: string) => o[k as 'status'] })),
        };
      }
      if (name === 'orders') {
        const uid = filters.find(([f]) => f === 'userId')?.[1] as string;
        return { empty: !db.paid.has(uid) };
      }
      if (filters.some(([f]) => f === 'cpfHash')) return { docs: [] };
      const cpf = filters.find(([f]) => f === 'cpf')?.[1];
      return {
        docs: Object.entries(db.users)
          .filter(([, u]) => u.cpf === cpf)
          .map(([id]) => ({ id })),
      };
    },
    doc: (id: string) => ({ get: async () => ({ data: () => db.users[id] }) }),
  });
  return { adminDb: { collection: (name: string) => query(name) } };
});

const { customerHasPaidOrder } = await import('./couponUsage');
const { cpfBlindIndex } = await import('@/lib/platform/piiCrypto');
const TEST_KEY = Buffer.alloc(32, 7).toString('base64');

describe('customerHasPaidOrder (cupom de primeira compra)', () => {
  beforeEach(() => {
    vi.stubEnv('PII_ENCRYPTION_KEY', '');
    db.users = {};
    db.paid = new Set();
    db.ordersByCpf = [];
  });

  it('conta nova sem pedido e sem CPF: primeira compra', async () => {
    db.users = { nova: {} };
    expect(await customerHasPaidOrder('nova')).toBe(false);
  });

  it('pedido pago na própria conta', async () => {
    db.users = { antiga: { cpf: '52998224725' } };
    db.paid.add('antiga');
    expect(await customerHasPaidOrder('antiga')).toBe(true);
  });

  it('conta nova com o CPF de quem já comprou não é primeira compra', async () => {
    db.users = { antiga: { cpf: '52998224725' }, nova: { cpf: '529.982.247-25' } };
    db.paid.add('antiga');
    expect(await customerHasPaidOrder('nova')).toBe(true);
  });

  it('mesmo CPF sem nenhum pedido pago continua primeira compra', async () => {
    db.users = { antiga: { cpf: '52998224725' }, nova: { cpf: '52998224725' } };
    expect(await customerHasPaidOrder('nova')).toBe(false);
  });

  it('compra do convidado juntado a outra conta: o CPF do pedido conta', async () => {
    vi.stubEnv('PII_ENCRYPTION_KEY', TEST_KEY);
    // O perfil do convidado (CPF X) foi apagado no merge; o pedido pago
    // ficou com o HMAC de X e com a conta de outro CPF.
    db.users = { nova: { cpf: '52998224725' } };
    db.ordersByCpf = [{ cpfHash: cpfBlindIndex('52998224725'), status: 'delivered' }];
    expect(await customerHasPaidOrder('nova')).toBe(true);
  });

  it('pedido com o CPF gravado mas não pago continua primeira compra', async () => {
    vi.stubEnv('PII_ENCRYPTION_KEY', TEST_KEY);
    db.users = { nova: { cpf: '52998224725' } };
    db.ordersByCpf = [
      { cpfHash: cpfBlindIndex('52998224725'), status: 'cancelled' },
      { cpfHash: cpfBlindIndex('11144477735'), status: 'paid' },
    ];
    expect(await customerHasPaidOrder('nova')).toBe(false);
  });

  it('muitos pedidos cancelados com o CPF não escondem a compra paga', async () => {
    vi.stubEnv('PII_ENCRYPTION_KEY', TEST_KEY);
    db.users = { nova: { cpf: '52998224725' } };
    const hash = cpfBlindIndex('52998224725');
    db.ordersByCpf = [
      ...Array.from({ length: 25 }, () => ({ cpfHash: hash, status: 'cancelled' })),
      { cpfHash: hash, status: 'delivered' },
    ];
    expect(await customerHasPaidOrder('nova')).toBe(true);
  });
});
