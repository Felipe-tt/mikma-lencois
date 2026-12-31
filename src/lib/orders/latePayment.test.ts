import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/test/fakeFirestore';

import { latePaymentWaiting } from './latePayment';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
vi.mock('@/lib/email/send', () => ({ sendEmail: vi.fn(async () => {}) }));
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: vi.fn(async () => {}) }));
vi.mock('@/lib/shipping/shippingLedger', () => ({ recordShippingCollected: vi.fn(async () => {}) }));
vi.mock('@/lib/nfe/service', () => ({ autoIssueNfe: vi.fn(async () => {}) }));
vi.mock('@/lib/orders/risk', () => ({ storeOrderRisk: vi.fn(async () => {}) }));
vi.mock('@/lib/orders/replacedOrder', () => ({ cancelOrdersReplacedBy: vi.fn(async () => {}) }));
vi.mock('@/lib/inventory/revalidateStock', () => ({ revalidateStock: () => {}, revalidateOrderStock: () => {} }));
const { confirmOrderPaid } = await import('./confirmPayment');

describe('pagamento recebido depois do vencimento', () => {
  it('espera a loja até marcar como pago ou estornar', () => {
    expect(latePaymentWaiting({ lateCaptureTxId: 'a', refundStatus: 'pending' })).toBe(true);
    expect(latePaymentWaiting({ lateCaptureTxId: 'a', refundStatus: 'processing' })).toBe(true);
    expect(latePaymentWaiting({ lateCaptureTxId: 'a', refundStatus: 'done' })).toBe(false);
    expect(latePaymentWaiting({ lateCaptureTxId: 'a', paidAt: 1 })).toBe(false);
    expect(latePaymentWaiting({})).toBe(false);
    expect(latePaymentWaiting(undefined)).toBe(false);
  });
});

describe('segundo PIX pago com o primeiro ainda por devolver', () => {
  beforeEach(resetDb);
  const pending = (refundStatus: string) =>
    seed('orders/p1', {
      userId: 'u1',
      status: 'pending_payment',
      items: [],
      payment: { method: 'pix', txId: 'pix_b', lateCaptureTxId: 'pix_a', refundStatus },
    });
  const payment = () => read('orders/p1')?.payment as Record<string, unknown>;

  it('o primeiro vira cobrança em dobro, com estorno no painel', async () => {
    pending('pending');
    expect(await confirmOrderPaid('p1', 'pix_b', 'PIX')).toBe(true);
    expect(payment()).toMatchObject({ txId: 'pix_b', duplicateTxIds: ['pix_a'] });
  });

  it('já devolvido: nada a estornar', async () => {
    pending('done');
    await confirmOrderPaid('p1', 'pix_b', 'PIX');
    expect(payment().duplicateTxIds).toBeUndefined();
  });
});
