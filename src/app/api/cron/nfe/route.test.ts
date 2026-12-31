import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Data = Record<string, unknown>;
interface Doc {
  id: string;
  data: () => Data;
  ref: { update: (d: Data) => Promise<void> };
}
const DELETE = Symbol('delete');
const state = vi.hoisted(() => ({
  orders: new Map<string, Record<string, unknown>>(),
  issued: [] as string[],
  retried: [] as string[],
  reads: 0,
  marcadorDesde: undefined as number | undefined,
  certificate: { expired: false, gapSince: null as number | null },
}));

vi.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: () => DELETE } }));
vi.mock('@/lib/platform/cronAuth', () => ({ cronUnauthorized: () => null }));
vi.mock('@/lib/nfe/certificate', () => ({ certificateInfo: async () => ({}) }));
vi.mock('@/lib/nfe/certificateWatch', () => ({ watchCertificate: async () => state.certificate }));
vi.mock('@/lib/settings/settings', () => ({ getSettings: async () => ({ nfeAutoEmitSince: '2000-01-01T00:00:00Z' }) }));
vi.mock('@/lib/nfe/config', () => ({ nfeConfigFrom: () => ({ autoEmit: true, environment: 'producao' }) }));
vi.mock('@/lib/nfe/service', () => ({
  nfeField: (env: string) => (env === 'producao' ? 'nfe' : 'nfeTeste'),
  syncNfe: async () => {},
  issueNfe: async (id: string) => {
    state.issued.push(id);
    // Como o serviço: a nota de produção tira o pedido da fila.
    const o = state.orders.get(id)!;
    o.nfe = { status: 'autorizada' };
    delete o.nfePendente;
  },
  retryTransientNfe: async (id: string) => {
    state.retried.push(id);
  },
  warnStaleNfeErrors: async () => 0,
}));
vi.mock('@/lib/firebase/admin', () => {
  type Filter = (o: Data) => boolean;
  const toDoc = (id: string): Doc => ({
    id,
    data: () => ({ ...state.orders.get(id) }),
    ref: {
      update: async (d: Data) => {
        const o = state.orders.get(id)!;
        for (const [k, v] of Object.entries(d)) {
          if (v === DELETE) delete o[k];
          else o[k] = v;
        }
      },
    },
  });
  // Consulta de mentira: where/orderBy/select/startAfter/limit sobre state.orders.
  const query = (filters: Filter[], after?: string, n?: number): unknown => ({
    where: (field: string, op: string, value: unknown) => {
      const get = (o: Data) => field.split('.').reduce<unknown>((v, k) => (v as Data | undefined)?.[k], o);
      const ms = (v: unknown) => (v instanceof Date ? v.getTime() : typeof v === 'string' ? Date.parse(v) : Number(v));
      const f: Filter =
        op === '=='
          ? o => get(o) === value
          : op === '>='
            ? o => get(o) !== undefined && ms(get(o)) >= ms(value)
            : op === '<'
              ? o => get(o) !== undefined && ms(get(o)) < ms(value)
              : () => false;
      return query([...filters, f], after, n);
    },
    orderBy: () => query(filters, after, n),
    select: () => query(filters, after, n),
    startAfter: (d: Doc) => query(filters, d.id, n),
    limit: (lim: number) => query(filters, after, lim),
    get: async () => {
      const all = [...state.orders.entries()]
        .filter(([, o]) => filters.length > 0 && filters.every(f => f(o)))
        .sort(([, a], [, b]) => Number((a.payment as Data).paidAt) - Number((b.payment as Data).paidAt))
        .map(([id]) => id);
      const start = after ? all.indexOf(after) + 1 : 0;
      const docs = all.slice(start, start + (n ?? all.length)).map(toDoc);
      state.reads += docs.length;
      return { docs, size: docs.length };
    },
  });
  const stats = {
    get: async () => ({ get: (f: string) => (f === 'marcadorDesde' ? state.marcadorDesde : undefined) }),
    set: async (d: { marcadorDesde: number }) => {
      state.marcadorDesde = d.marcadorDesde;
    },
  };
  return { adminDb: { collection: (c: string) => (c === 'stats' ? { doc: () => stats } : query([])) } };
});

const { GET } = await import('./route');
const HOUR = 60 * 60 * 1000;
let seq = 0;
const add = (id: string, extra: Data = {}, hoursAgo = 1) => {
  state.orders.set(id, {
    status: 'paid',
    nfePendente: true,
    payment: { paidAt: Date.now() - hoursAgo * HOUR - seq++ },
    ...extra,
  });
};
const runCron = () => GET(new NextRequest('https://x/api/cron/nfe'));

describe('cron da NF-e: emissão automática', () => {
  beforeEach(() => {
    state.orders.clear();
    state.issued = [];
    state.retried = [];
    state.reads = 0;
    state.marcadorDesde = Date.now() - 10 * 24 * HOUR; // marca já valendo
    seq = 0;
    state.certificate = { expired: false, gapSince: null };
  });

  it('certificado vencido: nada sai, e com o novo as notas que esperavam saem', async () => {
    add('esperou', {}, 10 * 24);
    add('antesDeVencer', {}, 20 * 24);
    state.certificate = { expired: true, gapSince: null };
    await runCron();
    expect(state.issued).toEqual([]);
    state.certificate = { expired: false, gapSince: Date.now() - 12 * 24 * HOUR };
    await runCron();
    expect(state.issued).toEqual(['esperou']);
  });

  it('lê só os pedidos na fila, não os pagos que já têm nota', async () => {
    for (let i = 0; i < 150; i++) add(`old${i}`, { nfe: { status: 'autorizada' } }, 2);
    for (const o of state.orders.values()) delete o.nfePendente;
    add('novo1');
    add('novo2');
    await runCron();
    expect(state.issued.sort()).toEqual(['novo1', 'novo2']);
    expect(state.reads).toBe(2);
  });

  it('para no teto por rodada', async () => {
    for (let i = 0; i < 60; i++) add(`p${String(i).padStart(2, '0')}`, {}, 60 - i);
    await runCron();
    expect(state.issued).toHaveLength(40);
    expect(state.issued[0]).toBe('p00');
    await runCron();
    expect(state.issued).toHaveLength(60);
  });

  it('segurado fica na fila e sai a nota depois de liberado', async () => {
    add('h1', { risk: { hold: true } });
    await runCron();
    expect(state.issued).toEqual([]);
    expect(state.orders.get('h1')!.nfePendente).toBe(true);
    state.orders.get('h1')!.risk = { hold: false };
    await runCron();
    expect(state.issued).toEqual(['h1']);
  });

  it('segurado por mais de 3 dias: sai a nota quando a equipe libera', async () => {
    add('h4', { risk: { hold: true } }, 5 * 24);
    await runCron();
    expect(state.issued).toEqual([]);
    state.orders.get('h4')!.risk = { hold: false, releasedAt: new Date().toISOString() };
    await runCron();
    expect(state.issued).toEqual(['h4']);
    await runCron();
    expect(state.issued).toEqual(['h4']);
  });

  it('liberado depois dos 3 dias: ignora quem já saiu da fila ou foi pago antes da emissão ligada', async () => {
    const released = { risk: { hold: false, releasedAt: new Date().toISOString() } };
    add('semFila', { ...released, nfePendente: undefined }, 5 * 24);
    add('antesDeLigar', released, 24 * 365 * 40);
    add(
      'liberadoHaTempo',
      { risk: { hold: false, releasedAt: new Date(Date.now() - 4 * 24 * HOUR).toISOString() } },
      10 * 24,
    );
    await runCron();
    expect(state.issued).toEqual([]);
  });

  it('falha passageira (emissão lança sem gravar nota): tenta de novo na próxima rodada', async () => {
    const service = await import('@/lib/nfe/service');
    const spy = vi.spyOn(service, 'issueNfe').mockRejectedValueOnce(new Error('SEFAZ fora'));
    add('f1');
    await runCron();
    expect(state.orders.get('f1')!.nfePendente).toBe(true);
    spy.mockRestore();
    await runCron();
    expect(state.issued).toEqual(['f1']);
  });

  it('cancelado, troca ou já com nota: sai da fila sem emitir', async () => {
    add('c1', { status: 'cancelled' });
    add('t1', { troca: { returnId: 'r1' } });
    add('n1', { nfe: { status: 'erro' } });
    await runCron();
    expect(state.issued).toEqual([]);
    for (const id of ['c1', 't1', 'n1']) expect(state.orders.get(id)!.nfePendente).toBeUndefined();
  });

  it('pedido pago antes da marca existir: a janela antiga ainda o pega, uma vez', async () => {
    state.marcadorDesde = undefined;
    add('antigo1', { nfePendente: undefined }, 5);
    add('antigo2', { nfePendente: undefined, nfe: { status: 'autorizada' } }, 5);
    add('marcado');
    await runCron();
    expect(state.issued.sort()).toEqual(['antigo1', 'marcado']);
    expect(state.marcadorDesde).toBeGreaterThan(Date.now());
  });

  it('janela antiga vencida: não varre mais os pagos sem marca', async () => {
    state.marcadorDesde = Date.now() - 4 * 24 * HOUR;
    add('semMarca', { nfePendente: undefined }, 1);
    await runCron();
    expect(state.issued).toEqual([]);
    expect(state.reads).toBe(0);
  });

  it('rejeitada por falha passageira: fica na fila e tenta de novo depois da espera, até o teto', async () => {
    const MIN = 60_000;
    const transient = (min: number, retentativas = 0) => ({
      nfe: {
        status: 'erro',
        passageira: true,
        numero: 7,
        chave: '4'.repeat(44),
        retentativas,
        updatedAt: new Date(Date.now() - min * MIN).toISOString(),
      },
    });
    add('espera', transient(2));
    add('pronta', transient(15));
    add('teto', transient(999, 5));
    await runCron();
    expect(state.issued).toEqual([]);
    expect(state.retried).toEqual(['pronta']);
    expect(state.orders.get('espera')!.nfePendente).toBe(true);
    expect(state.orders.get('pronta')!.nfePendente).toBe(true);
    expect(state.orders.get('teto')!.nfePendente).toBeUndefined();
  });

  it('consulta do município fora do ar (sem número): fica na fila e tenta de novo depois da espera', async () => {
    const MIN = 60_000;
    const noMunicipality = (min: number) => ({
      nfe: {
        status: 'pendente_dados',
        passageira: true,
        retentativas: 0,
        updatedAt: new Date(Date.now() - min * MIN).toISOString(),
      },
    });
    add('cepEspera', noMunicipality(2));
    add('cepPronta', noMunicipality(15));
    add('cepInvalido', { nfe: { status: 'pendente_dados', updatedAt: new Date(0).toISOString() } });
    await runCron();
    expect(state.issued).toEqual([]);
    expect(state.retried).toEqual(['cepPronta']);
    expect(state.orders.get('cepEspera')!.nfePendente).toBe(true);
    expect(state.orders.get('cepInvalido')!.nfePendente).toBeUndefined();
  });
});
