import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
const getPixTransfer = vi.fn();
vi.mock('@/lib/payments/abacatepayApi', () => ({ getPixTransfer }));
const notifyInApp = vi.fn(async (..._a: unknown[]) => {});
const notifySeller = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/push/notifyInApp', () => ({ notifyInApp }));
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller }));
const { checkRecentPixRefunds } = await import('./pixRefundCheck');

const refund = (at: string) => ({ status: 'feito', via: 'pix', cents: 5000, transferId: 't1', at });

describe('PIX da devolução recusado depois', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    seed('orders/o1', { payment: { partialRefundCents: 5000 } });
    seed('returns/r1', { orderId: 'o1', estorno: refund(new Date().toISOString()) });
  });

  it('recusado: desfaz no pedido e avisa a equipe uma vez só', async () => {
    getPixTransfer.mockResolvedValue({ ok: true, data: { status: 'FAILED' } });
    expect(await checkRecentPixRefunds()).toEqual({ conferidos: 1, recusados: 1 });
    expect(read('returns/r1')).toMatchObject({ estorno: { status: 'falhou' } });
    expect(read('orders/o1')).toMatchObject({ payment: { partialRefundCents: 0 } });
    expect(await checkRecentPixRefunds()).toEqual({ conferidos: 0, recusados: 0 });
    expect(notifyInApp).toHaveBeenCalledTimes(1);
    expect(notifySeller).toHaveBeenCalledTimes(1);
  });

  it('pago, sem resposta ou antigo: não mexe', async () => {
    getPixTransfer.mockResolvedValue({ ok: true, data: { status: 'COMPLETE' } });
    await checkRecentPixRefunds();
    getPixTransfer.mockResolvedValue({ ok: false });
    await checkRecentPixRefunds();
    expect(read('returns/r1')).toMatchObject({ estorno: { status: 'feito' } });
    seed('returns/r1', { orderId: 'o1', estorno: refund('2020-01-01T00:00:00.000Z') });
    expect(await checkRecentPixRefunds()).toEqual({ conferidos: 0, recusados: 0 });
    expect(notifySeller).not.toHaveBeenCalled();
  });
});
