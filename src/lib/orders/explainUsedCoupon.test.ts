import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
const { explainUsedCoupon } = await import('./couponUsage');

const used = 'Você já usou este cupom';

describe('cupom preso num pedido não pago', () => {
  beforeEach(() => {
    resetDb();
    seed('orders/ord_11111111aaaa1111', { userId: 'u1', status: 'payment_expired', couponCode: 'DEZ' });
    seed('orders/ord_22222222bbbb2222', { userId: 'u2', status: 'delivered', couponCode: 'DEZ' });
  });

  it('PIX vencido: diz em que pedido o cupom está', async () => {
    expect(await explainUsedCoupon('DEZ', 'u1', used)).toMatch(/pedido #AAAA1111, que ainda não foi pago/);
  });

  it('já usado de verdade, outro cupom ou outro motivo: o texto não muda', async () => {
    expect(await explainUsedCoupon('DEZ', 'u2', used)).toBe(used);
    expect(await explainUsedCoupon('VINTE', 'u1', used)).toBe(used);
    expect(await explainUsedCoupon('DEZ', 'u1', 'Cupom expirado')).toBe('Cupom expirado');
  });
});
