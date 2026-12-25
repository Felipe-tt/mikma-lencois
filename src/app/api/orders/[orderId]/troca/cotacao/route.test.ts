import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
vi.mock('@/lib/auth/loginTicket', () => ({ requireTrustedLogin: async () => null }));
vi.mock('@/lib/settings/settings', () => ({ getSettings: async () => ({}) }));
vi.mock('@/lib/shipping/shippingPricing', async importOriginal => ({
  computeShippingOptions: vi.fn(async () => ({
    options: [
      {
        carrier: 'correios_pac',
        label: 'PAC',
        priceCents: 2000,
        realPriceCents: 2000,
        estimatedDays: 5,
        available: true,
      },
    ],
    uberSandbox: false,
  })),
  unitWeightKg: (await importOriginal<typeof import('@/lib/shipping/shippingPricing')>()).unitWeightKg,
}));
const { POST } = await import('./route');

const quote = (body: unknown) =>
  POST(apiReq('/api/orders/pedido1/troca/cotacao', { token: 'cliente', body }), {
    params: Promise.resolve({ orderId: 'pedido1' }),
  });

const sheet = { sku: 'lencol_casal', productId: 'lencol', productName: 'Lençol', quantity: 1, unitPrice: 30000 };
const other = { sku: 'edredom_casal', productId: 'edredom', productName: 'Edredom', quantity: 1, unitPrice: 30000 };
const baseOrder = {
  userId: 'cliente1',
  status: 'delivered',
  address: { cep: '89010000' },
  delivery: { carrier: 'correios_pac', priceCents: 2000 },
  items: [sheet, other],
  productsCents: 60000,
  shippingCents: 2000,
};
const exchangeForPillowcase = {
  items: [{ sku: 'lencol_casal', quantity: 1 }],
  novos: [{ no: 'lencol_casal', productId: 'fronha', variantId: 'p', quantity: 1 }],
};

describe('POST /api/orders/[orderId]/troca/cotacao', () => {
  beforeEach(() => {
    resetDb();
    seed('products/fronha', { name: 'Fronha', price: 2000, active: true, variants: [{ id: 'p', size: 'Padrão' }] });
    seed('products/lencol', { name: 'Lençol', price: 30000, active: true, variants: [{ id: 'casal', size: 'Casal' }] });
  });

  it('sem desconto no pedido: a sobra é a diferença de preço menos o frete', async () => {
    seed('orders/pedido1', { ...baseOrder, discountCents: 0, totalCents: 62000 });
    const res = await quote(exchangeForPillowcase);
    expect(res.status).toBe(200);
    // 2.000 da fronha + 2.000 de frete - 30.000 do lençol.
    expect(await res.json()).toMatchObject({ saldoCents: -26000, diferencaCents: -28000, freteCents: 2000 });
  });

  it('cupom de 50%: devolve no máximo o que o cliente pagou pela peça', async () => {
    // Pagou 15.000 pelo lençol (metade). Pelo preço cheio, recebia 26.000 de volta.
    seed('orders/pedido1', { ...baseOrder, discountCents: 30000, couponDiscountCents: 30000, totalCents: 32000 });
    const res = await quote(exchangeForPillowcase);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.saldoCents).toBe(-11000);
    // Diferença e frete continuam somando o saldo mostrado ao cliente.
    expect(body.diferencaCents + body.freteCents).toBe(body.saldoCents);
  });

  it('pedido de reenvio de troca (pago só o frete): nada volta em dinheiro', async () => {
    seed('orders/pedido1', {
      ...baseOrder,
      items: [sheet],
      productsCents: 30000,
      discountCents: 30000,
      totalCents: 2000,
    });
    const res = await quote(exchangeForPillowcase);
    expect((await res.json()).saldoCents).toBe(0);
  });

  describe('troca de troca: a peça recebida na primeira troca já foi paga', () => {
    // Pedido da peça nova da primeira troca: o lençol veio no lugar de outra
    // peça de 30.000 paga cheia; o cliente só pagou o frete do reenvio.
    const replacement = (troca: Record<string, unknown>) => ({
      ...baseOrder,
      items: [sheet],
      productsCents: 30000,
      shippingCents: 2000,
      delivery: { carrier: 'correios_pac', priceCents: 2000 },
      discountCents: 30000,
      totalCents: 2000,
      troca: { returnId: 'troca1', origemOrderId: 'origem', ...troca },
    });

    it('o crédito pago da primeira troca conta como pago: devolve a diferença', async () => {
      seed('orders/pedido1', replacement({ creditoPagoCents: 30000 }));
      const body = await (await quote(exchangeForPillowcase)).json();
      // Igual a quem comprou o lençol direto: 30.000 - 2.000 da fronha - 2.000 de frete.
      expect(body.saldoCents).toBe(-26000);
      expect(body.diferencaCents + body.freteCents).toBe(body.saldoCents);
    });

    it('nunca devolve mais do que foi pago: crédito de peça comprada com 50% vale a metade', async () => {
      seed('orders/pedido1', replacement({ creditoPagoCents: 15000 }));
      const body = await (await quote(exchangeForPillowcase)).json();
      expect(body.saldoCents).toBe(-11000);
    });

    it('pedido de troca de antes do campo: calcula o crédito pela primeira troca', async () => {
      seed('orders/origem', {
        ...baseOrder,
        items: [other],
        productsCents: 30000,
        discountCents: 0,
        totalCents: 32000,
      });
      seed('returns/troca1', { orderId: 'origem', items: [{ sku: 'edredom_casal', quantity: 1 }], saldoCents: 2000 });
      seed('orders/pedido1', replacement({}));
      expect((await (await quote(exchangeForPillowcase)).json()).saldoCents).toBe(-26000);
    });

    it('primeira troca que já devolveu dinheiro: o que voltou sai do crédito', async () => {
      // Pagou 30.000 pelo edredom, trocou pelo lençol de 20.000 e recebeu 8.000.
      seed('orders/origem', {
        ...baseOrder,
        items: [other],
        productsCents: 30000,
        discountCents: 0,
        totalCents: 32000,
      });
      seed('returns/troca1', { orderId: 'origem', items: [{ sku: 'edredom_casal', quantity: 1 }], saldoCents: -8000 });
      seed('orders/pedido1', {
        ...replacement({}),
        items: [{ ...sheet, unitPrice: 20000 }],
        productsCents: 20000,
        discountCents: 22000,
        totalCents: 0,
      });
      // Crédito pago 22.000 (30.000 - 8.000), mas as peças valem 20.000: no máximo 20.000 - 2.000 - 2.000.
      expect((await (await quote(exchangeForPillowcase)).json()).saldoCents).toBe(-16000);
    });
  });

  it('peça nova mais cara: o cliente paga a diferença cheia, como antes', async () => {
    seed('products/king', { name: 'Lençol King', price: 40000, active: true, variants: [{ id: 'k', size: 'King' }] });
    seed('orders/pedido1', { ...baseOrder, discountCents: 30000, totalCents: 32000 });
    const res = await quote({
      items: [{ sku: 'lencol_casal', quantity: 1 }],
      novos: [{ no: 'lencol_casal', productId: 'king', variantId: 'k', quantity: 1 }],
    });
    expect(await res.json()).toMatchObject({ saldoCents: 12000, diferencaCents: 10000 });
  });
});
