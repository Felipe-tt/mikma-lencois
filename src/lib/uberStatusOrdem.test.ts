import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Webhook da Uber fora de ordem não volta a corrida nem repete avisos. */
vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: vi.fn() }));
vi.mock('@/lib/push/notifyInApp', () => ({ notifyInApp: vi.fn() }));
vi.mock('@/lib/email/deliveryStatusEmail', () => ({ notifyCustomerDeliveryStatus: vi.fn() }));
vi.mock('@/lib/settings', () => ({ getSettings: vi.fn(async () => ({})) }));
vi.mock('@/lib/shipping-pricing', () => ({ geocodeCep: vi.fn() }));
vi.mock('@/lib/routing', () => ({ fetchRoute: vi.fn() }));
vi.mock('@/lib/uber-direct', () => ({ uberGetDelivery: vi.fn(), uberPincode: vi.fn(), uberReturnId: vi.fn() }));
vi.mock('@/lib/uberProof', () => ({ saveUberProof: vi.fn() }));
vi.mock('@/lib/shipping-ledger', () => ({ recordShippingSpent: vi.fn(async () => {}) }));

const { adminDb, read, resetDb, seed } = await import('@/app/api/__tests__/fakeFirestore');
const { applyUberStatus, regressao } = await import('./uberDeliverySync');
const { notifyCustomerDeliveryStatus } = await import('@/lib/email/deliveryStatusEmail');

const ORDER = 'orders/o1';
const ref = () => adminDb.collection('orders').doc('o1') as unknown as FirebaseFirestore.DocumentReference;
const delivery = () => read(ORDER)?.delivery as Record<string, unknown>;

beforeEach(() => {
  resetDb();
  vi.clearAllMocks();
});

describe('ordem dos status da corrida', () => {
  it('depois da coleta, status anterior atrasado é ignorado', async () => {
    seed(ORDER, {
      status: 'shipped',
      items: [],
      delivery: { carrier: 'uber_direct', uberDirectDeliveryId: 'del_1', uberLastStatus: 'dropoff' },
    });
    expect(await applyUberStatus(ref(), 'del_1', 'pickup_complete')).toBe(false);
    expect(await applyUberStatus(ref(), 'del_1', 'pickup')).toBe(false);
    expect(delivery().uberLastStatus).toBe('dropoff');
    expect(notifyCustomerDeliveryStatus).not.toHaveBeenCalled();
    expect(await applyUberStatus(ref(), 'del_1', 'delivered')).toBe(true);
    expect(read(ORDER)?.status).toBe('delivered');
  });

  it('antes da coleta, a volta para "pending" (troca de entregador) vale', async () => {
    seed(ORDER, {
      status: 'shipped',
      items: [],
      delivery: { carrier: 'uber_direct', uberDirectDeliveryId: 'del_1', uberLastStatus: 'pickup' },
    });
    expect(await applyUberStatus(ref(), 'del_1', 'pending')).toBe(true);
    expect(delivery().uberLastStatus).toBe('pending');
  });

  it('cancelamento e devolução sempre passam', () => {
    expect(regressao('dropoff', 'canceled')).toBe(false);
    expect(regressao('dropoff', 'returned')).toBe(false);
    expect(regressao(undefined, 'pending')).toBe(false);
    expect(regressao('pickup_complete', 'dropoff')).toBe(false);
  });
});
