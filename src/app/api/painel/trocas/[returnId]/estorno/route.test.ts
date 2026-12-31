import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ZodType } from 'zod';

import { refundCharge, sendPixTransfer } from '@/lib/payments/abacatepayApi';

import { POST } from './route';

type Doc = Record<string, unknown>;
const returns: Record<string, Doc> = {};
const orders: Record<string, Doc> = {};
const written: Array<{ col: string; id: string; patch: Doc }> = [];
const storeSettings: Doc = {};
const customer = { cpf: '' };

const ref = (
  col: string,
  id: string,
): { col: string; id: string; collection: (sub: string) => { doc: (d: string) => unknown } } => ({
  col,
  id,
  collection: (sub: string) => ({ doc: (d: string) => ref(`${col}/${id}/${sub}`, d) }),
});
const store = (col: string) => (col === 'returns' ? returns : orders);

vi.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    serverTimestamp: () => 'TS',
    arrayUnion: (v: unknown) => v,
    increment: (n: number) => n,
    delete: () => undefined,
  },
}));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: (col: string) => ({
      doc: (id: string) => ({
        ...ref(col, id),
        update: async (patch: Doc) => {
          written.push({ col, id, patch });
        },
        set: async (patch: Doc) => {
          written.push({ col, id, patch });
        },
        get: async () => {
          const d = col === 'settings' ? storeSettings : {};
          return { get: (k: string) => d[k], data: () => d };
        },
      }),
      where: (_f: string, _op: string, v: unknown) => ({ query: { col, orderId: v } }),
    }),
    runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        get: async (r: { col?: string; id?: string; query?: { col: string; orderId: unknown } }) => {
          if (r.query) {
            const docs = Object.entries(store(r.query.col))
              .filter(([, d]) => d.orderId === r.query!.orderId)
              .map(([id, d]) => ({ id, data: () => d }));
            return { docs };
          }
          const d = store(r.col!)[r.id!];
          return { exists: !!d, id: r.id, data: () => d, get: (k: string) => d?.[k] };
        },
        update: (r: { col: string; id: string }, patch: Doc) => {
          written.push({ col: r.col, id: r.id, patch });
        },
        set: (r: { col: string; id: string }, patch: Doc) => {
          written.push({ col: r.col, id: r.id, patch });
        },
      }),
  },
}));
vi.mock('@/lib/platform/security', () => ({
  requireStaff: async () => ({ uid: 'staff1' }),
  limitPerMinute: async () => null,
  validateBody: async (req: NextRequest, schema: ZodType) => {
    const r = schema.safeParse(await req.json());
    return r.success ? { ok: true, data: r.data } : { ok: false, response: NextResponse.json({}, { status: 400 }) };
  },
}));
vi.mock('@/lib/staff/staffName', () => ({ staffName: async () => 'Equipe' }));
vi.mock('@/lib/platform/piiCrypto', () => ({ readPii: () => ({ cpf: customer.cpf }) }));
vi.mock('@/lib/payments/abacatepayApi', () => ({
  refundCharge: vi.fn(),
  sendPixTransfer: vi.fn(),
  getPixTransfer: vi.fn(),
}));
vi.mock('@/lib/email/cancelledEmail', () => ({ notifyOrderRefunded: vi.fn(async () => {}) }));
vi.mock('@/lib/push/notifyInApp', () => ({ notifyInApp: vi.fn(async () => {}) }));
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: vi.fn(async () => {}) }));

const returnDoc = (extra: Doc = {}) => ({
  orderId: 'o1',
  type: 'devolucao',
  status: 'concluida',
  items: [{ sku: 'a', quantity: 1 }],
  ...extra,
});
const requestRefund = (id: string) =>
  POST(
    new NextRequest(`http://x/api/painel/trocas/${id}/estorno`, {
      method: 'POST',
      body: JSON.stringify({ modo: 'fora' }),
    }),
    { params: Promise.resolve({ returnId: id }) },
  );

describe('POST /api/painel/trocas/[returnId]/estorno: teto por pedido', () => {
  beforeEach(() => {
    for (const k of Object.keys(returns)) delete returns[k];
    for (const k of Object.keys(orders)) delete orders[k];
    written.length = 0;
    orders.o1 = {
      totalCents: 10000,
      status: 'delivered',
      items: [{ sku: 'a', quantity: 1, unitPrice: 10000 }],
      payment: { paidAt: 'x' },
    };
  });

  it('primeira devolução do pedido: devolve', async () => {
    returns.r1 = returnDoc();
    const res = await requestRefund('r1');
    expect(res.status).toBe(200);
    expect(written.some(g => g.id === 'r1' && (g.patch.estorno as { status?: string })?.status === 'feito')).toBe(true);
  });

  it('outra devolução do pedido inteiro já devolvida: barra no servidor', async () => {
    returns.r1 = returnDoc({ estorno: { status: 'feito', cents: 10000 } });
    returns.r2 = returnDoc();
    const res = await requestRefund('r2');
    expect(res.status).toBe(409);
    expect(written).toHaveLength(0);
  });

  it('peça que veio de troca: devolve também o que foi pago no pedido anterior', async () => {
    orders.o1 = { ...orders.o1, totalCents: 2000, troca: { creditoPagoCents: 10000 } };
    returns.r1 = returnDoc();
    expect(await (await requestRefund('r1')).json()).toMatchObject({ cents: 12000 });
  });

  it('outra em andamento também conta', async () => {
    returns.r1 = returnDoc({ estorno: { status: 'processando', cents: 10000, claimAt: Date.now() } });
    returns.r2 = returnDoc();
    expect((await requestRefund('r2')).status).toBe(409);
  });
});

describe('POST /api/painel/trocas/[returnId]/estorno: taxa do PIX gravada pela equipe', () => {
  const requestPixRefund = (id: string) =>
    POST(
      new NextRequest(`http://x/api/painel/trocas/${id}/estorno`, {
        method: 'POST',
        body: JSON.stringify({ modo: 'abacatepay' }),
      }),
      { params: Promise.resolve({ returnId: id }) },
    );
  beforeEach(() => {
    for (const k of Object.keys(returns)) delete returns[k];
    for (const k of Object.keys(storeSettings)) delete storeSettings[k];
    written.length = 0;
    customer.cpf = '12345678909';
    vi.mocked(sendPixTransfer).mockReset();
    vi.mocked(sendPixTransfer).mockResolvedValue({
      ok: true,
      data: { id: 'tx1', status: 'COMPLETE', platformFee: 80 },
    } as never);
    // Duas peças, volta uma: parte do pedido, sai por PIX no CPF.
    orders.o1 = {
      totalCents: 10000,
      status: 'delivered',
      items: [{ sku: 'a', quantity: 2, unitPrice: 5000 }],
      payment: { paidAt: 'x' },
    };
  });

  it('valor absurdo nas settings não engorda o PIX: vale a taxa da tabela', async () => {
    storeSettings.abacatePixFeeCents = 9_999_999;
    returns.r1 = returnDoc();
    expect((await requestPixRefund('r1')).status).toBe(200);
    expect(vi.mocked(sendPixTransfer).mock.calls[0][0].amount).toBe(5000 + 80);
  });

  it('taxa razoável salva continua valendo', async () => {
    storeSettings.abacatePixFeeCents = 95;
    returns.r1 = returnDoc();
    expect((await requestPixRefund('r1')).status).toBe(200);
    expect(vi.mocked(sendPixTransfer).mock.calls[0][0].amount).toBe(5000 + 95);
  });

  it('PIX recusado: frase simples para a vendedora, detalhe no log sem o CPF', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(sendPixTransfer).mockResolvedValue({
      ok: false,
      status: 400,
      error: 'Pix key 12345678909 not found',
    } as never);
    returns.r1 = returnDoc();
    const res = await requestPixRefund('r1');
    expect(res.status).toBe(502);
    const { error } = await res.json();
    expect(error).toBe(
      'O PIX para o cliente não foi enviado. Se o CPF do cliente não tiver chave PIX, devolva por fora e registre.',
    );
    expect(error).not.toMatch(/abacate|not found/i);
    const line = String(log.mock.calls[0]);
    expect(line).toContain('not found');
    expect(line).not.toContain('12345678909');
    log.mockRestore();
  });

  it('estorno do pedido inteiro recusado: frase simples, detalhe no log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(refundCharge).mockResolvedValue({ ok: false, status: 400, error: 'Charge already refunded' } as never);
    orders.o1 = {
      totalCents: 10000,
      status: 'delivered',
      items: [{ sku: 'a', quantity: 1, unitPrice: 10000 }],
      payment: { method: 'pix', txId: 'pix_1', paidAt: 'x' },
    };
    returns.r1 = returnDoc();
    const res = await requestPixRefund('r1');
    expect(res.status).toBe(502);
    const { error } = await res.json();
    expect(error).toBe('O estorno não foi aceito agora. Tente de novo daqui a pouco ou devolva por fora e registre.');
    expect(error).not.toMatch(/abacate|refunded/i);
    expect(String(log.mock.calls[0])).toContain('Charge already refunded');
    expect(sendPixTransfer).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
