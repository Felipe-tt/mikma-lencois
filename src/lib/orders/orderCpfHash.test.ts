import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentReference } from 'firebase-admin/firestore';

/**
 * O pedido nasce com o HMAC do CPF do perfil (cpfHash): a compra continua
 * achada pelo CPF mesmo depois de o perfil sumir.
 */
const state = vi.hoisted(() => ({ keys: [] as string[], written: null as Record<string, unknown> | null }));

vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: () => ({ doc: (id: string) => ({ id, get: async () => ({ exists: true, data: () => ({ quantity: 10, reserved: 0 }) }) }) }),
    runTransaction: async (fn: (tx: unknown) => Promise<void>) => fn({
      get: async () => ({ exists: true, data: () => ({ quantity: 10, reserved: 0 }) }),
      update: () => {},
      set: (_ref: unknown, data: Record<string, unknown>) => { state.written = data; },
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
vi.mock('@/lib/revalidarEstoque', () => ({ revalidarEstoque: () => {} }));

const { orderCpfHash, reserveStockAndCreateOrder } = await import('./placeOrder');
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
    state.keys = []; state.written = null;
    vi.mocked(customerCouponKeys).mockClear();
  });

  it('com CPF no perfil, o pedido é gravado com o HMAC', async () => {
    state.keys = ['cpf_abc'];
    const err = await reserveStockAndCreateOrder({ uid: 'u', cart, coupon: noCoupon, orderRef: {} as DocumentReference, order: { userId: 'u' } });
    expect(err).toBeNull();
    expect(state.written).toEqual({ userId: 'u', cpfHash: 'abc' });
  });

  it('sem CPF (ou sem chave de PII), o pedido sai sem o campo', async () => {
    await reserveStockAndCreateOrder({ uid: 'u', cart, coupon: noCoupon, orderRef: {} as DocumentReference, order: { userId: 'u' } });
    expect(state.written).toEqual({ userId: 'u' });
  });

  it('reusa a chave do cupom sem ler o perfil de novo', async () => {
    expect(await orderCpfHash('u', ['cpf_xyz'])).toBe('xyz');
    expect(customerCouponKeys).not.toHaveBeenCalled();
    expect(await orderCpfHash('u', ['cpf_'])).toBeNull();
  });
});
