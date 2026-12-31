import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Cupom limitado por cliente só vale com o CPF no perfil (conta pelo CPF). */
const state = vi.hoisted(() => ({ coupon: {} as Record<string, unknown>, keys: [] as string[] }));

vi.mock('@/lib/firebase/admin', () => ({
  adminDb: { collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => state.coupon }) }) }) },
}));
vi.mock('@/lib/orders/couponUsage', () => ({
  CPF_KEY_PREFIX: 'cpf_',
  ORDER_CPF_FIELD: 'cpfHash',
  customerCouponKeys: async () => state.keys,
  couponCustomerUsage: async () => ({ uses: 0, hasPaidOrder: false }),
  consumeCouponUse: () => {},
  explainUsedCoupon: async (_c: string, _u: string, reason: string) => reason,
}));
vi.mock('@/lib/inventory/revalidateStock', () => ({ revalidateStock: () => {} }));

const { quoteCartCoupon, couponLimitedPerCustomer } = await import('./placeOrder');

const base = { code: 'BEMVINDO', type: 'percent', value: 10, active: true };

describe('quoteCartCoupon e o CPF', () => {
  beforeEach(() => {
    vi.stubEnv('PII_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'));
    state.keys = [];
  });

  it('cupom de primeira compra sem CPF no perfil: pede o CPF', async () => {
    state.coupon = { ...base, firstPurchaseOnly: true };
    const q = await quoteCartCoupon('BEMVINDO', 'u', 10_000);
    expect(q.needsCpf).toBe(true);
    expect(q.couponDiscountCents).toBe(0);
  });

  it('com o CPF, o desconto vale e a chave vai junto', async () => {
    state.coupon = { ...base, maxUsesPerCustomer: 1 };
    state.keys = ['cpf_abc'];
    const q = await quoteCartCoupon('BEMVINDO', 'u', 10_000);
    expect(q.needsCpf).toBeUndefined();
    expect(q.couponDiscountCents).toBe(1_000);
    expect(q.couponKeys).toEqual(['cpf_abc']);
  });

  it('cupom sem limite por cliente não precisa de CPF', async () => {
    state.coupon = { ...base };
    const q = await quoteCartCoupon('BEMVINDO', 'u', 10_000);
    expect(q.needsCpf).toBeUndefined();
    expect(q.couponDiscountCents).toBe(1_000);
  });

  it('limite por cliente', () => {
    expect(couponLimitedPerCustomer({ firstPurchaseOnly: true })).toBe(true);
    expect(couponLimitedPerCustomer({ maxUsesPerCustomer: 2 })).toBe(true);
    expect(couponLimitedPerCustomer({ maxUsesPerCustomer: 0 })).toBe(false);
    expect(couponLimitedPerCustomer({ maxUsesPerCustomer: null })).toBe(false);
  });
});
