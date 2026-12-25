import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Doc = Record<string, unknown>;
const orders: Record<string, Doc> = {};
const tracked: string[][] = [];

function query(col: string, filters: Array<[string, string, unknown]> = [], after?: string, n?: number) {
  const pick = (d: Doc, path: string) => path.split('.').reduce<unknown>((o, k) => (o as Doc | undefined)?.[k], d);
  return {
    where: (f: string, op: string, v: unknown) => query(col, [...filters, [f, op, v]], after, n),
    orderBy: () => query(col, filters, after, n),
    startAfter: (d: { id: string }) => query(col, filters, d.id, n),
    limit: (k: number) => query(col, filters, after, k),
    get: async () => {
      const src = col === 'orders' ? orders : {};
      const all = Object.keys(src)
        .sort()
        .filter(id =>
          filters.every(([f, op, v]) =>
            op === 'in' ? (v as unknown[]).includes(pick(src[id], f)) : pick(src[id], f) === v,
          ),
        )
        .filter(id => !after || id > after)
        .slice(0, n)
        .map(id => ({ id, data: () => src[id] }));
      return { docs: all, size: all.length };
    },
  };
}

vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: (col: string) => ({ ...query(col), doc: () => ({ set: async () => {}, update: async () => {} }) }),
  },
}));
vi.mock('firebase-admin/firestore', () => ({ FieldPath: { documentId: () => '__name__' } }));
vi.mock('@/lib/platform/cronAuth', () => ({ cronUnauthorized: () => null }));
vi.mock('@/lib/shipping/correiosTracking', () => ({
  trackObjects: async (codes: string[]) => {
    tracked.push(codes);
    return new Map();
  },
  postedAt: () => null,
  deliveredAt: () => null,
}));
vi.mock('@/lib/orders/advanceStatus', () => ({
  advanceOrderStatus: async () => {},
  StatusError: class extends Error {},
}));
vi.mock('@/lib/push/notifyInApp', () => ({ notifyInApp: async () => {} }));
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: async () => {} }));
vi.mock('@/lib/returns/notifyCustomer', () => ({ notifyCustomer: async () => 'enviado' }));

const { GET } = await import('./route');
const req = () => new NextRequest('https://mikma.com.br/api/cron/correios-rastreio');

beforeEach(() => {
  for (const k of Object.keys(orders)) delete orders[k];
  tracked.length = 0;
});

describe('cron correios-rastreio', () => {
  it('acompanha todos os pedidos dos Correios, em páginas, e só eles', async () => {
    // Muitos pedidos de outra transportadora antes (no id) não tiram os dos Correios.
    for (let i = 0; i < 600; i++) {
      orders[`a${String(i).padStart(4, '0')}`] = {
        status: 'shipped',
        delivery: { carrier: 'uber_direct', trackingCode: 'X' },
      };
    }
    for (let i = 0; i < 700; i++) {
      orders[`c${String(i).padStart(4, '0')}`] = {
        status: 'shipped',
        delivery: {
          carrier: i % 2 ? 'correios_pac' : 'correios_sedex',
          trackingCode: `AB${String(i).padStart(9, '0')}BR`,
        },
      };
    }
    orders.entregue = { status: 'delivered', delivery: { carrier: 'correios_pac', trackingCode: 'AB999999999BR' } };
    const res = await (await GET(req())).json();
    expect(res.checked).toBe(700);
    expect(tracked[0]).toHaveLength(700);
    expect(tracked[0]).not.toContain('AB999999999BR');
  });
});
