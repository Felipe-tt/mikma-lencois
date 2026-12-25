import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
const { getCouponSnap, markWebhookDelivered, noteCardProcessing, webhookDeliverySeen } =
  await import('./repository.server');

const ID = 'ord_00000000abcd1234';

describe('payments/repository.server', () => {
  beforeEach(() => resetDb());

  it('entrega do webhook: id vira documento seguro e fica marcada com prazo', async () => {
    expect(await webhookDeliverySeen('evt/1:2')).toBe(false);
    await markWebhookDelivered('evt/1:2', 'transparent.completed');
    const doc = read('webhook_deliveries/evt_1_2');
    expect(doc?.event).toBe('transparent.completed');
    expect(doc?.expireAt).toBeDefined();
    expect(await webhookDeliverySeen('evt/1:2')).toBe(true);
  });

  it('cartão sem resposta: anota "em análise" sem mudar o status', async () => {
    seed(`orders/${ID}`, { status: 'pending_payment', timeline: [] });
    await noteCardProcessing(ID, '2026-01-01T00:00:00.000Z');
    const order = read(`orders/${ID}`)!;
    expect(order.status).toBe('pending_payment');
    expect(order.updatedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(JSON.stringify(order.timeline)).toContain('payment_processing');
  });

  it('cupom pelo código', async () => {
    seed('coupons/BEMVINDO', { type: 'percent', value: 10 });
    expect((await getCouponSnap('BEMVINDO')).data()).toEqual({ type: 'percent', value: 10 });
    expect((await getCouponSnap('OUTRO')).exists).toBe(false);
  });
});
