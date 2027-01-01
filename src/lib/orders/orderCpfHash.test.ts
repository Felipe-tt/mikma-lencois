import type { DocumentReference } from 'firebase-admin/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * O pedido nasce com o HMAC do CPF do perfil (cpfHash): a compra continua
 * achada pelo CPF mesmo depois de o perfil sumir.
 */
const state = vi.hoisted(() => ({
  keys: [] as string[],
  written: null as Record<string, unknown> | null,
  sets: [] as Array<[unknown, Record<string, unknown>]>,
}));

vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: () => {
      // Consulta dos pedidos pendentes (teto de peças): nenhum.
      const query = { where: () => query, limit: () => query, get: async () => ({ docs: [] }) };
      return {
        ...query,
        doc: (id: string) => ({ id, get: async () => ({ exists: true, data: () => ({ quantity: 10, reserved: 0 }) }) }),
      };
    },
    runTransaction: async (fn: (tx: unknown) => Promise<void>) =>
      fn({
        // O pedido novo ainda não existe; estoque e perfil, sim.
        get: async (ref: { pedidoNovo?: boolean }) => ({
          exists: !ref.pedidoNovo,
          docs: [],
          data: () => ({ quantity: 10, reserved: 0 }),
          get: () => undefined,
        }),
        update: () => {},
        set: (ref: unknown, data: Record<string, unknown>) => {
          state.sets.push([ref, data]);
          if (!(ref as { custos?: boolean }).custos) state.written = data;
        },
      }),
  },
}));
vi.mock('@/lib/orders/couponUsage', () => ({
  CPF_KEY_PREFIX: 'cpf_',
  ORDER_CPF_FIELD: 'cpfHash',
  customerCouponKeys: vi.fn(async () => state.keys),
  couponCustomerUsage: async () => ({ uses: 0, hasPaidOrder: false }),
  consumeCouponUse: () => {},
}));
vi.mock('@/lib/inventory/revalidateStock', () => ({ revalidateStock: () => {} }));

const { reserveStockAndCreateOrder, deliveryFields, shippingCosts } = await import('./placeOrder');
const { orderCpfHash } = await import('./pendingOrders');
const { customerCouponKeys } = await import('@/lib/orders/couponUsage');

const cart = {
  sanitizedItems: [{ productId: 'p', sku: 'sku1', quantity: 1 }],
  verifiedItems: [],
  productMap: {},
  productsCents: 10_000,
  totalWeightKg: 1,
} as unknown as Parameters<typeof reserveStockAndCreateOrder>[0]['cart'];
const noCoupon = { couponDiscountCents: 0, couponCode: null, couponPaidBefore: false };

describe('cpfHash no pedido novo', () => {
  beforeEach(() => {
    state.keys = [];
    state.written = null;
    state.sets = [];
    vi.mocked(customerCouponKeys).mockClear();
  });

  it('com CPF no perfil, o pedido é gravado com o HMAC', async () => {
    state.keys = ['cpf_abc'];
    const err = await reserveStockAndCreateOrder({
      uid: 'u',
      cart,
      coupon: noCoupon,
      orderRef: { pedidoNovo: true } as unknown as DocumentReference,
      order: { userId: 'u' },
      maxReservedUnits: 30,
    });
    expect(err).toBeNull();
    expect(state.written).toEqual({ userId: 'u', cpfHash: 'abc' });
  });

  it('sem CPF (ou sem chave de PII), o pedido sai sem o campo', async () => {
    await reserveStockAndCreateOrder({
      uid: 'u',
      cart,
      coupon: noCoupon,
      orderRef: { pedidoNovo: true } as unknown as DocumentReference,
      order: { userId: 'u' },
      maxReservedUnits: 30,
    });
    expect(state.written).toEqual({ userId: 'u' });
  });

  it('custo real do frete vai para os custos internos, na mesma transação', async () => {
    const costsDoc = { custos: true };
    const orderRef = {
      pedidoNovo: true,
      collection: (c: string) => ({ doc: (d: string) => (c === 'interno' && d === 'custos' ? costsDoc : null) }),
    };
    await reserveStockAndCreateOrder({
      uid: 'u',
      cart,
      coupon: noCoupon,
      orderRef: orderRef as unknown as DocumentReference,
      order: { userId: 'u' },
      custos: { realPriceCents: 2500 },
      maxReservedUnits: 30,
    });
    expect(state.written).toEqual({ userId: 'u' });
    expect(state.sets).toContainEqual([costsDoc, { realPriceCents: 2500 }]);
  });

  it('campos de entrega do pedido não levam o custo real nem o quoteId', () => {
    const choice = {
      matchedShipping: {
        carrier: 'uber_direct',
        label: 'Motoboy',
        priceCents: 0,
        realPriceCents: 1800,
        estimatedDays: 0,
        quoteId: 'q1',
      },
      uberSandbox: false,
    } as unknown as Parameters<typeof deliveryFields>[0];
    const f = deliveryFields(choice);
    expect(f.delivery).toEqual({
      carrier: 'uber_direct',
      label: 'Motoboy',
      priceCents: 0,
      estimatedDays: 0,
      uberSandbox: false,
    });
    expect(f.selectedShipping).not.toHaveProperty('quoteId');
    expect(shippingCosts(choice)).toEqual({ realPriceCents: 1800 });
  });

  it('reusa a chave do cupom sem ler o perfil de novo', async () => {
    expect(await orderCpfHash('u', ['cpf_xyz'])).toBe('xyz');
    expect(customerCouponKeys).not.toHaveBeenCalled();
    expect(await orderCpfHash('u', ['cpf_'])).toBeNull();
  });
});
