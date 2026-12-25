import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Banco de mentira com documentos por caminho, transação que aplica as
 * escritas e FieldValue simplificado: o bastante para ver o uso do cupom
 * somado e devolvido na conta e no CPF do cliente.
 */
const db = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  auth: {} as Record<string, { email?: string; emailVerified?: boolean }>,
}));

vi.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    increment: (n: number) => ({ __inc: n }),
    arrayUnion: (...v: unknown[]) => ({ __union: v }),
    serverTimestamp: () => 'agora',
    delete: () => ({ __delete: true }),
  },
}));

vi.mock('@/lib/firebase/admin', () => {
  const snap = (path: string) => {
    const data = db.docs.get(path);
    return { exists: !!data, data: () => data, get: (f: string) => data?.[f] };
  };
  const empty = { get: async () => ({ empty: true, docs: [] }) };
  const query = { where: () => query, limit: () => empty };
  const colRef = (path: string): Record<string, unknown> => ({
    ...query,
    doc: (id: string) => docRef(`${path}/${id}`),
  });
  const docRef = (path: string): Record<string, unknown> => ({
    path,
    get: async () => snap(path),
    collection: (name: string) => colRef(`${path}/${name}`),
  });
  const apply = (path: string, patch: Record<string, unknown>, merge: boolean) => {
    const cur: Record<string, unknown> = merge ? { ...(db.docs.get(path) ?? {}) } : {};
    for (const [k, v] of Object.entries(patch)) {
      if (v && typeof v === 'object' && '__inc' in v) {
        cur[k] = ((cur[k] as number | undefined) ?? 0) + (v as { __inc: number }).__inc;
      } else if (v && typeof v === 'object' && '__union' in v) {
        cur[k] = [...new Set([...((cur[k] as unknown[] | undefined) ?? []), ...(v as { __union: unknown[] }).__union])];
      } else cur[k] = v;
    }
    db.docs.set(path, cur);
  };
  const tx = {
    get: async (ref: { path: string }) => snap(ref.path),
    set: (ref: { path: string }, d: Record<string, unknown>, o?: { merge?: boolean }) => apply(ref.path, d, !!o?.merge),
    update: (ref: { path: string }, d: Record<string, unknown>) => apply(ref.path, d, true),
    delete: (ref: { path: string }) => db.docs.delete(ref.path),
  };
  return {
    adminDb: {
      collection: (name: string) => colRef(name),
      runTransaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    },
    adminAuth: { getUser: async (uid: string) => db.auth[uid] ?? {} },
  };
});

const { customerCouponKeys, couponCustomerUsage, consumeCouponUse, releaseCouponUse } = await import('./couponUsage');
const { adminDb } = await import('@/lib/firebase/admin');
const { cpfBlindIndex } = await import('@/lib/platform/piiCrypto');

const KEY = Buffer.alloc(32, 7).toString('base64');
const use = async (uid: string) => {
  const keys = await customerCouponKeys(uid);
  await adminDb.runTransaction(async tx => {
    consumeCouponUse(tx, 'BEMVINDO', uid, keys);
  });
};
const uses = async (uid: string) => (await couponCustomerUsage('BEMVINDO', uid, undefined, false)).uses;

describe('limite do cupom por cliente, cruzando contas', () => {
  beforeEach(() => {
    vi.stubEnv('PII_ENCRYPTION_KEY', KEY);
    db.docs = new Map([['coupons/BEMVINDO', { usedCount: 0 }]]);
    db.auth = {};
  });

  it('chave: só o CPF do perfil, nunca o e-mail', async () => {
    db.docs.set('users/a', { cpf: '529.982.247-25' });
    db.auth.a = { email: 'ana@mail.com', emailVerified: true };
    db.auth.b = { email: 'ana@mail.com', emailVerified: true };
    expect(await customerCouponKeys('a')).toEqual([`cpf_${cpfBlindIndex('52998224725')}`]);
    expect(await customerCouponKeys('b')).toEqual([]);
  });

  it('sem a chave de PII fica só a conta', async () => {
    vi.stubEnv('PII_ENCRYPTION_KEY', '');
    db.docs.set('users/a', { cpf: '52998224725' });
    expect(await customerCouponKeys('a')).toEqual([]);
  });

  it('conta nova com o mesmo CPF já conta o uso da outra', async () => {
    db.docs.set('users/a', { cpf: '52998224725' });
    db.docs.set('users/b', { cpf: '529.982.247-25' });
    await use('a');
    expect(await uses('b')).toBe(1);
    expect(await uses('c')).toBe(0);
    expect(db.docs.get('coupons/BEMVINDO')?.usedCount).toBe(1);
  });

  it('mesmo e-mail sem o mesmo CPF não conta, e chave email_ antiga é ignorada', async () => {
    db.auth.a = { email: 'ana@mail.com', emailVerified: true };
    db.auth.b = { email: 'ana@mail.com', emailVerified: true };
    await use('a');
    expect(await uses('b')).toBe(0);
    // Gravar só aceita chave de CPF.
    await adminDb.runTransaction(async tx => {
      consumeCouponUse(tx, 'BEMVINDO', 'c', ['email_x']);
    });
    expect(db.docs.has('coupons/BEMVINDO/clientes/email_x')).toBe(false);
    expect(db.docs.get('coupons/BEMVINDO/clientes/c')?.chaves).toBeUndefined();
    // Ler também: um contador email_ antigo não soma.
    db.docs.set('coupons/BEMVINDO/clientes/email_y', { usos: 3 });
    expect((await couponCustomerUsage('BEMVINDO', 'd', undefined, false, ['email_y'])).uses).toBe(0);
  });

  it('devolver pedido antigo com chave email_ não mexe nela nem fica negativo', async () => {
    db.docs.set('users/a', { cpf: '52998224725' });
    const cpfKey = `cpf_${cpfBlindIndex('52998224725')}`;
    db.docs.set('coupons/BEMVINDO', { usedCount: 1 });
    db.docs.set('coupons/BEMVINDO/clientes/a', { usos: 1, chaves: [cpfKey, 'email_z'] });
    db.docs.set(`coupons/BEMVINDO/clientes/${cpfKey}`, { usos: 1 });
    db.docs.set('coupons/BEMVINDO/clientes/email_z', { usos: 0 });
    await releaseCouponUse('BEMVINDO', 'a');
    expect(db.docs.get(`coupons/BEMVINDO/clientes/${cpfKey}`)?.usos).toBe(0);
    expect(db.docs.get('coupons/BEMVINDO/clientes/a')?.usos).toBe(0);
    expect(db.docs.get('coupons/BEMVINDO/clientes/email_z')?.usos).toBe(0);
    await releaseCouponUse('BEMVINDO', 'a');
    expect(db.docs.get(`coupons/BEMVINDO/clientes/${cpfKey}`)?.usos).toBe(0);
  });

  it('devolver o uso tira da conta e das chaves, sem ficar negativo', async () => {
    db.docs.set('users/a', { cpf: '52998224725' });
    db.docs.set('users/b', { cpf: '52998224725' });
    await use('a');
    await releaseCouponUse('BEMVINDO', 'a');
    expect(await uses('b')).toBe(0);
    expect(await uses('a')).toBe(0);
    expect(db.docs.get('coupons/BEMVINDO')?.usedCount).toBe(0);
    await releaseCouponUse('BEMVINDO', 'a');
    expect(await uses('b')).toBe(0);
    expect(db.docs.get('coupons/BEMVINDO')?.usedCount).toBe(0);
  });
});
