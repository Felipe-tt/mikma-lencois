import { describe, expect, it, vi } from 'vitest';

const products: Record<string, Record<string, unknown>> = {};
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: () => ({
      doc: (id: string) => ({ get: async () => ({ id, exists: id in products, data: () => products[id] }) }),
    }),
  },
}));
vi.mock('@/lib/shipping/shippingPricing', async importOriginal => ({
  computeShippingOptions: vi.fn(async () => ({
    options: [
      {
        carrier: 'correios_pac',
        label: 'PAC',
        priceCents: 2190,
        realPriceCents: 2190,
        estimatedDays: 5,
        available: true,
      },
    ],
    uberSandbox: false,
  })),
  unitWeightKg: (await importOriginal<typeof import('@/lib/shipping/shippingPricing')>()).unitWeightKg,
}));

const { exchangeBalance, calculateExchange } = await import('./reship');
const { computeShippingOptions } = await import('@/lib/shipping/shippingPricing');

describe('exchangeBalance', () => {
  it('mesmo preço: o cliente paga só o frete do novo envio', () => {
    expect(exchangeBalance(39990, 39990, 2190)).toBe(2190);
  });
  it('peça mais cara: diferença mais frete', () => {
    expect(exchangeBalance(29990, 39990, 2190)).toBe(12190);
  });
  it('peça mais barata: a diferença abate o frete e o resto volta', () => {
    expect(exchangeBalance(39990, 29990, 2190)).toBe(-7810);
  });
  it('defeito (frete por conta da loja): nada a pagar', () => {
    expect(exchangeBalance(39990, 39990, 0)).toBe(0);
  });
});

describe('calcularTroca: peso do novo envio', () => {
  it('produto sem peso usa o padrão das Configurações, igual ao checkout', async () => {
    products.p1 = { name: 'Lençol', price: 39990, variants: [{ id: 'v1', size: 'Casal' }] };
    products.p2 = { name: 'Fronha', price: 9990, weightKg: 0.4, variants: [{ id: 'v1', size: 'Padrão' }] };
    const r = await calculateExchange(
      { address: { cep: '89010000' }, delivery: { carrier: 'correios_pac' } },
      [{ unitPrice: 39990, quantity: 1 }],
      [
        { productId: 'p1', variantId: 'v1', quantity: 2 },
        { productId: 'p2', variantId: 'v1', quantity: 1 },
      ],
      false,
      { defaultItemWeightKg: 1.5 } as Parameters<typeof calculateExchange>[4],
    );
    expect(r.ok).toBe(true);
    expect(vi.mocked(computeShippingOptions).mock.calls[0][3]).toBeCloseTo(3.4);
  });
});
