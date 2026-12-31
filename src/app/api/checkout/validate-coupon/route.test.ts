import { beforeEach, describe, expect, it, vi } from 'vitest';

import { rateLimit } from '@/lib/platform/rateLimit';
import { apiReq, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
const couponCustomerUsage = vi.fn(async (..._a: unknown[]) => ({ uses: 0, hasPaidOrder: false }));
vi.mock('@/lib/orders/couponUsage', () => ({
  couponCustomerUsage,
  explainUsedCoupon: async (_c: string, _u: string, reason: string) => reason,
}));
const { POST } = await import('./route');

const check = (body: unknown, token: string | null = 'cliente') =>
  POST(apiReq('/api/checkout/validate-coupon', { token, body }));
const future = '2099-01-01T00:00:00Z';

describe('POST /api/checkout/validate-coupon', () => {
  beforeEach(() => {
    resetDb();
    vi.mocked(rateLimit).mockResolvedValue(true);
    couponCustomerUsage.mockReset().mockResolvedValue({ uses: 0, hasPaidOrder: false });
    seed('coupons/DEZ', { code: 'DEZ', type: 'percent', value: 10, expiresAt: future, usedCount: 0, active: true });
    seed('coupons/CEM', { code: 'CEM', type: 'fixed', value: 10_000, expiresAt: future, usedCount: 0, active: true });
  });

  it('sem login: 401 (não dá para adivinhar cupom sem conta)', async () => {
    expect((await check({ code: 'DEZ', orderCents: 10_000 }, null)).status).toBe(401);
    expect((await check({ code: 'DEZ', orderCents: 10_000 }, 'token-falso')).status).toBe(401);
  });

  it('acima do limite de tentativas: 429', async () => {
    vi.mocked(rateLimit).mockResolvedValue(false);
    expect((await check({ code: 'DEZ', orderCents: 10_000 })).status).toBe(429);
  });

  it.each([
    [{ code: '', orderCents: 100 }],
    [{ code: 'DEZ/../x', orderCents: 100 }],
    [{ code: 'DEZ', orderCents: 0 }],
    [{ code: 'DEZ', orderCents: -500 }],
    [{ code: 'DEZ', orderCents: 10.5 }],
    [{ code: 'DEZ', orderCents: 10_000_001 }],
    ['{quebrado'],
  ])('entrada inválida: 400 (%j)', async body => {
    expect((await check(body)).status).toBe(400);
  });

  it('cupom inexistente: 404', async () => {
    expect((await check({ code: 'NADA', orderCents: 10_000 })).status).toBe(404);
  });

  it('código em minúsculas vale o mesmo cupom', async () => {
    const res = await check({ code: 'dez', orderCents: 12_345 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ discountCents: 1235 });
    expect(couponCustomerUsage).toHaveBeenCalledWith('DEZ', 'cliente1');
  });

  it('desconto fixo nunca passa do valor dos produtos', async () => {
    expect(await (await check({ code: 'CEM', orderCents: 4_000 })).json()).toEqual({ discountCents: 4_000 });
  });

  it('cupom inativo, vencido ou esgotado: 400', async () => {
    seed('coupons/OFF', { code: 'OFF', type: 'percent', value: 10, expiresAt: future, usedCount: 0, active: false });
    seed('coupons/VELHO', {
      code: 'VELHO',
      type: 'percent',
      value: 10,
      expiresAt: '2020-01-01T00:00:00Z',
      usedCount: 0,
      active: true,
    });
    seed('coupons/FIM', {
      code: 'FIM',
      type: 'percent',
      value: 10,
      expiresAt: future,
      usedCount: 5,
      maxUses: 5,
      active: true,
    });
    for (const code of ['OFF', 'VELHO', 'FIM']) {
      expect((await check({ code, orderCents: 10_000 })).status).toBe(400);
    }
  });

  it('cliente que já usou o limite dele: 400', async () => {
    seed('coupons/UMA', {
      code: 'UMA',
      type: 'percent',
      value: 10,
      expiresAt: future,
      usedCount: 1,
      active: true,
      maxUsesPerCustomer: 1,
    });
    couponCustomerUsage.mockResolvedValue({ uses: 1, hasPaidOrder: true });
    const res = await check({ code: 'UMA', orderCents: 10_000 });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Você já usou este cupom');
  });
});
