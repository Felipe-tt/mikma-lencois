import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import type { ZodType } from 'zod';

type Doc = Record<string, unknown>;
const returns: Record<string, Doc> = {};
const orders: Record<string, Doc> = {};
const gravados: { col: string; id: string; patch: Doc }[] = [];

const ref = (col: string, id: string): { col: string; id: string; collection: (sub: string) => { doc: (d: string) => unknown } } =>
  ({ col, id, collection: (sub: string) => ({ doc: (d: string) => ref(`${col}/${id}/${sub}`, d) }) });
const store = (col: string) => (col === 'returns' ? returns : orders);

vi.mock('firebase-admin/firestore', () => ({
  FieldValue: { serverTimestamp: () => 'TS', arrayUnion: (v: unknown) => v, increment: (n: number) => n, delete: () => undefined },
}));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: (col: string) => ({
      doc: (id: string) => ({ ...ref(col, id), update: async (patch: Doc) => { gravados.push({ col, id, patch }); }, get: async () => ({ get: () => undefined }) }),
      where: (_f: string, _op: string, v: unknown) => ({ query: { col, orderId: v } }),
    }),
    runTransaction: async <T,>(fn: (tx: unknown) => Promise<T>) => fn({
      get: async (r: { col?: string; id?: string; query?: { col: string; orderId: unknown } }) => {
        if (r.query) {
          const docs = Object.entries(store(r.query.col)).filter(([, d]) => d.orderId === r.query!.orderId)
            .map(([id, d]) => ({ id, data: () => d }));
          return { docs };
        }
        const d = store(r.col!)[r.id!];
        return { exists: !!d, id: r.id, data: () => d, get: (k: string) => d?.[k] };
      },
      update: (r: { col: string; id: string }, patch: Doc) => { gravados.push({ col: r.col, id: r.id, patch }); },
      set: (r: { col: string; id: string }, patch: Doc) => { gravados.push({ col: r.col, id: r.id, patch }); },
    }),
  },
}));
vi.mock('@/lib/security', () => ({
  requireStaff: async () => ({ uid: 'staff1' }),
  limitPerMinute: async () => null,
  validateBody: async (req: NextRequest, schema: ZodType) => {
    const r = schema.safeParse(await req.json());
    return r.success ? { ok: true, data: r.data } : { ok: false, response: NextResponse.json({}, { status: 400 }) };
  },
}));
vi.mock('@/lib/staffName', () => ({ staffName: async () => 'Equipe' }));
vi.mock('@/lib/piiCrypto', () => ({ readPii: () => ({ cpf: '' }) }));
vi.mock('@/lib/abacatepayApi', () => ({ refundCharge: vi.fn(), sendPixTransfer: vi.fn(), getPixTransfer: vi.fn() }));
vi.mock('@/lib/email/cancelledEmail', () => ({ notifyOrderRefunded: vi.fn(async () => {}) }));
vi.mock('@/lib/push/notifyInApp', () => ({ notifyInApp: vi.fn(async () => {}) }));
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: vi.fn(async () => {}) }));

import { POST } from './route';

const devolucao = (extra: Doc = {}) => ({
  orderId: 'o1', type: 'devolucao', status: 'concluida', items: [{ sku: 'a', quantity: 1 }], ...extra,
});
const pedir = (id: string) => POST(
  new NextRequest(`http://x/api/painel/trocas/${id}/estorno`, { method: 'POST', body: JSON.stringify({ modo: 'fora' }) }),
  { params: Promise.resolve({ returnId: id }) },
);

describe('POST /api/painel/trocas/[returnId]/estorno: teto por pedido', () => {
  beforeEach(() => {
    for (const k of Object.keys(returns)) delete returns[k];
    for (const k of Object.keys(orders)) delete orders[k];
    gravados.length = 0;
    orders.o1 = { totalCents: 10000, status: 'delivered', items: [{ sku: 'a', quantity: 1, unitPrice: 10000 }], payment: { paidAt: 'x' } };
  });

  it('primeira devolução do pedido: devolve', async () => {
    returns.r1 = devolucao();
    const res = await pedir('r1');
    expect(res.status).toBe(200);
    expect(gravados.some(g => g.id === 'r1' && (g.patch.estorno as { status?: string })?.status === 'feito')).toBe(true);
  });

  it('outra devolução do pedido inteiro já devolvida: barra no servidor', async () => {
    returns.r1 = devolucao({ estorno: { status: 'feito', cents: 10000 } });
    returns.r2 = devolucao();
    const res = await pedir('r2');
    expect(res.status).toBe(409);
    expect(gravados).toHaveLength(0);
  });

  it('outra em andamento também conta', async () => {
    returns.r1 = devolucao({ estorno: { status: 'processando', cents: 10000, claimAt: Date.now() } });
    returns.r2 = devolucao();
    expect((await pedir('r2')).status).toBe(409);
  });
});
