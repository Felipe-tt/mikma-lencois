import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, paths, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
vi.mock('@/lib/inventory/revalidarEstoque', () => ({ revalidarEstoqueDoPedido: () => {} }));
const confirmOrderPaid = vi.fn(async (..._a: unknown[]) => true);
vi.mock('@/lib/orders/confirmPayment', () => ({ confirmOrderPaid }));
const { POST } = await import('./route');

const create = () =>
  POST(apiReq('/api/painel/trocas/r1/reenvio', { token: 'vendedor' }), { params: Promise.resolve({ returnId: 'r1' }) });
const variant = { id: 'casal', size: 'Casal' };
const shipping = {
  carrier: 'correios_pac',
  label: 'PAC',
  priceCents: 2000,
  realPriceCents: 1800,
  estimatedDays: 5,
  uberSandbox: false,
};
const newOrder = () => read(paths('orders/').find(p => p !== 'orders/origem')!)!;

describe('POST /api/painel/trocas/[returnId]/reenvio: crédito pago da troca', () => {
  beforeEach(() => {
    resetDb();
    confirmOrderPaid.mockClear();
    seed('inventory/lencol_casal', { quantity: 5, reserved: 0 });
  });

  const troca = (saldoCents: number) => ({
    orderId: 'origem',
    userId: 'cliente1',
    type: 'troca',
    status: 'aprovada',
    items: [{ sku: 'edredom_casal', productId: 'edredom', productName: 'Edredom', variant, quantity: 1 }],
    novos: [
      {
        no: 'edredom_casal',
        sku: 'lencol_casal',
        productId: 'lencol',
        productName: 'Lençol',
        variant,
        quantity: 1,
        unitPrice: 30000,
      },
    ],
    freteNovo: shipping,
    freteCents: 2000,
    saldoCents,
  });
  const original = (extra: Record<string, unknown> = {}) => ({
    userId: 'cliente1',
    status: 'delivered',
    address: { cep: '89010000' },
    items: [
      { sku: 'edredom_casal', productId: 'edredom', productName: 'Edredom', variant, quantity: 1, unitPrice: 30000 },
    ],
    productsCents: 30000,
    discountCents: 0,
    totalCents: 32000,
    shippingCents: 2000,
    payment: { method: 'pix' },
    ...extra,
  });

  it('peça devolvida paga cheia: o pedido novo guarda o crédito pago inteiro', async () => {
    seed('orders/origem', original());
    seed('returns/r1', troca(2000));
    expect((await create()).status).toBe(200);
    const o = newOrder();
    expect(o.discountCents).toBe(30000);
    expect((o.troca as { creditoPagoCents: number }).creditoPagoCents).toBe(30000);
  });

  it('peça devolvida comprada com 50%: o crédito pago é só a metade', async () => {
    seed('orders/origem', original({ discountCents: 15000, couponDiscountCents: 15000, totalCents: 17000 }));
    seed('returns/r1', troca(2000));
    expect((await create()).status).toBe(200);
    expect((newOrder().troca as { creditoPagoCents: number }).creditoPagoCents).toBe(15000);
  });
});
