import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Banco de mentira com documentos por caminho, transação que aplica as
 * escritas e FieldValue simplificado: o bastante para ver o uso do cupom
 * somado e devolvido na conta e nas chaves do cliente (CPF, e-mail).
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
      if (v && typeof v === 'object' && '__inc' in v) cur[k] = ((cur[k] as number | undefined) ?? 0) + (v as { __inc: number }).__inc;
      else if (v && typeof v === 'object' && '__union' in v) cur[k] = [...new Set([...((cur[k] as unknown[] | undefined) ?? []), ...(v as { __union: unknown[] }).__union])];
      else cur[k] = v;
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
    adminDb: { collection: (name: string) => colRef(name), runTransaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx) },
    adminAuth: { getUser: async (uid: string) => db.auth[uid] ?? {} },
  };
});

const { customerCouponKeys, couponCustomerUsage, consumeCouponUse, releaseCouponUse } = await import('./couponUsage');
const { adminDb } = await import('@/lib/firebase/admin');
const { cpfBlindIndex } = await import('@/lib/piiCrypto');

const KEY = Buffer.alloc(32, 7).toString('base64');
const use = async (uid: string) => {
  const keys = await customerCouponKeys(uid);
  await adminDb.runTransaction(async tx => { consumeCouponUse(tx, 'BEMVINDO', uid, keys); });
};
const usos = async (uid: string) => (await couponCustomerUsage('BEMVINDO', uid, undefined, false)).uses;

describe('limite do cupom por cliente, cruzando contas', () => {
  beforeEach(() => {
    vi.stubEnv('PII_ENCRYPTION_KEY', KEY);
    db.docs = new Map([['coupons/BEMVINDO', { usedCount: 0 }]]);
    db.auth = {};
  });

  it('chaves: CPF do perfil e só e-mail verificado', async () => {
    db.docs.set('users/a', { cpf: '529.982.247-25' });
    db.auth.a = { email: 'Ana@Mail.com ', emailVerified: true };
    db.auth.b = { email: 'ana@mail.com', emailVerified: false };
    const a = await customerCouponKeys('a');
    expect(a).toHaveLength(2);
    expect(a[0]).toBe(`cpf_${cpfBlindIndex('52998224725')}`);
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
    expect(await usos('b')).toBe(1);
    expect(await usos('c')).toBe(0);
    expect(db.docs.get('coupons/BEMVINDO')?.usedCount).toBe(1);
  });

  it('mesmo e-mail verificado em outra conta também conta', async () => {
    db.auth.a = { email: 'ana@mail.com', emailVerified: true };
    db.auth.b = { email: 'ANA@mail.com', emailVerified: true };
    await use('a');
    expect(await usos('b')).toBe(1);
  });

  it('devolver o uso tira da conta e das chaves, sem ficar negativo', async () => {
    db.docs.set('users/a', { cpf: '52998224725' });
    db.docs.set('users/b', { cpf: '52998224725' });
    await use('a');
    await releaseCouponUse('BEMVINDO', 'a');
    expect(await usos('b')).toBe(0);
    expect(await usos('a')).toBe(0);
    expect(db.docs.get('coupons/BEMVINDO')?.usedCount).toBe(0);
    await releaseCouponUse('BEMVINDO', 'a');
    expect(await usos('b')).toBe(0);
    expect(db.docs.get('coupons/BEMVINDO')?.usedCount).toBe(0);
  });
});
