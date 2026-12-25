import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ZodType } from 'zod';

import { POST } from './route';

// Trocas já gravadas no banco e as que outra requisição grava "no meio".
let gravadas: Array<Record<string, unknown>> = [];
let gravadasNoMeio: Array<Record<string, unknown>> = [];
const criadas: Array<Record<string, unknown>> = [];

const order = {
  userId: 'u1',
  status: 'delivered',
  customerName: 'Ana',
  delivery: { carrier: 'correios_pac', deliveredAt: new Date().toISOString() },
  items: [{ sku: 'p_v', productId: 'p', productName: 'Lençol', quantity: 1, unitPrice: 10000 }],
};

const query = (docs: () => Array<Record<string, unknown>>) => ({
  get: async () => {
    const list = docs();
    return { size: list.length, docs: list.map(d => ({ get: (k: string) => d[k] })) };
  },
});

vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: (name: string) =>
      name === 'orders'
        ? { doc: (id: string) => ({ get: async () => ({ exists: true, id, data: () => order }) }) }
        : {
            where: () => query(() => gravadas),
            doc: () => ({ id: 'ret1' }),
          },
    runTransaction: async <T>(fn: (tx: unknown) => Promise<T>) => {
      gravadas = [...gravadas, ...gravadasNoMeio];
      return fn({
        get: (q: { get: () => Promise<unknown> }) => q.get(),
        create: (_ref: unknown, data: Record<string, unknown>) => {
          criadas.push(data);
        },
      });
    },
  },
}));
vi.mock('@/lib/platform/security', () => {
  return {
    requireTrustedUser: async () => ({ uid: 'u1' }),
    tooManyRequests: () => NextResponse.json({}, { status: 429 }),
    validateBody: async (req: NextRequest, schema: ZodType) => {
      const r = schema.safeParse(await req.json());
      return r.success ? { ok: true, data: r.data } : { ok: false, response: NextResponse.json({}, { status: 400 }) };
    },
  };
});
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => 0 }));
vi.mock('@/lib/push/notifyInApp', () => ({ notifyInApp: vi.fn(async () => {}) }));
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: vi.fn(async () => {}) }));
vi.mock('@/lib/returns/avisarCliente', () => ({ avisarCliente: vi.fn(async () => {}) }));
vi.mock('@/lib/settings/settings', () => ({ getSettings: async () => ({}) }));
vi.mock('@/lib/returns/reenvio', () => ({ calcularTroca: vi.fn() }));

const pedir = () =>
  POST(
    new NextRequest('http://x/api/orders/o1/troca', {
      method: 'POST',
      body: JSON.stringify({
        type: 'devolucao',
        motivo: 'Desisti da compra',
        reason: '',
        semUso: true,
        items: [{ sku: 'p_v', quantity: 1 }],
      }),
    }),
    { params: Promise.resolve({ orderId: 'o1' }) },
  );

describe('POST /api/orders/[orderId]/troca', () => {
  beforeEach(() => {
    gravadas = [];
    gravadasNoMeio = [];
    criadas.length = 0;
  });

  it('cria a devolução', async () => {
    const res = await pedir();
    expect(res.status).toBe(200);
    expect(criadas).toHaveLength(1);
  });

  it('outra devolução gravada no meio: não abre a segunda', async () => {
    gravadasNoMeio = [{ status: 'solicitada', items: [{ sku: 'p_v', quantity: 1 }] }];
    const res = await pedir();
    expect(res.status).toBe(409);
    expect(criadas).toHaveLength(0);
  });
});
