import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

type Doc = { id: string; data: () => Record<string, unknown> };
const state = vi.hoisted(() => ({ paid: [] as { id: string; data: () => Record<string, unknown> }[], issued: [] as string[] }));

vi.mock('@/lib/cronAuth', () => ({ cronUnauthorized: () => null }));
vi.mock('@/lib/nfe/certificate', () => ({ certificateInfo: async () => ({}) }));
vi.mock('@/lib/settings', () => ({ getSettings: async () => ({ nfeAutoEmitSince: '2000-01-01T00:00:00Z' }) }));
vi.mock('@/lib/nfe/config', () => ({ nfeConfigFrom: () => ({ autoEmit: true, environment: 'producao' }) }));
vi.mock('@/lib/nfe/service', () => ({
  nfeField: (env: string) => `nfe_${env}`,
  syncNfe: async () => {},
  issueNfe: async (id: string) => { state.issued.push(id); },
  warnStaleNfeErrors: async () => 0,
}));
vi.mock('@/lib/firebase/admin', () => {
  // Consulta de mentira: where/orderBy/startAfter/limit sobre state.paid.
  const query = (opts: { paid?: boolean; after?: string; n?: number }) => ({
    where: (field: string) => query({ ...opts, paid: field === 'payment.paidAt' }),
    orderBy: () => query(opts),
    startAfter: (d: Doc) => query({ ...opts, after: d.id }),
    limit: (n: number) => query({ ...opts, n }),
    get: async () => {
      if (!opts.paid) return { docs: [], size: 0 };
      const start = opts.after ? state.paid.findIndex(d => d.id === opts.after) + 1 : 0;
      const docs = state.paid.slice(start, start + (opts.n ?? state.paid.length));
      return { docs, size: docs.length };
    },
  });
  return { adminDb: { collection: () => query({}) } };
});

const { GET } = await import('./route');
const order = (id: string, withNote: boolean): Doc => ({ id, data: () => ({ status: 'paid', ...(withNote ? { nfe_producao: { status: 'autorizada' } } : {}) }) });

describe('cron da NF-e: emissão automática', () => {
  beforeEach(() => { state.paid = []; state.issued = []; });

  it('emite para pedidos novos depois de 150 mais antigos que já têm nota', async () => {
    state.paid = [...Array.from({ length: 150 }, (_, i) => order(`old${i}`, true)), order('novo1', false), order('novo2', false)];
    await GET(new NextRequest('https://x/api/cron/nfe'));
    expect(state.issued).toEqual(['novo1', 'novo2']);
  });

  it('para no teto por rodada', async () => {
    state.paid = Array.from({ length: 60 }, (_, i) => order(`p${i}`, false));
    await GET(new NextRequest('https://x/api/cron/nfe'));
    expect(state.issued).toHaveLength(40);
    expect(state.issued[0]).toBe('p0');
  });
});
