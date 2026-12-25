import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Webhook da Uber fora de ordem não volta a corrida nem repete avisos. */
vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: vi.fn() }));
vi.mock('@/lib/push/notifyInApp', () => ({ notifyInApp: vi.fn() }));
vi.mock('@/lib/email/deliveryStatusEmail', () => ({ notifyCustomerDeliveryStatus: vi.fn() }));
vi.mock('@/lib/settings/settings', () => ({ getSettings: vi.fn(async () => ({})) }));
vi.mock('@/lib/shipping/shippingPricing', () => ({ geocodeCep: vi.fn() }));
vi.mock('@/lib/shipping/routing', () => ({ fetchRoute: vi.fn() }));
vi.mock('@/lib/shipping/uberDirect', () => ({ uberGetDelivery: vi.fn(), uberPincode: vi.fn(), uberReturnId: vi.fn() }));
vi.mock('@/lib/shipping/uberProof', () => ({ saveUberProof: vi.fn() }));
vi.mock('@/lib/shipping/shippingLedger', () => ({ recordShippingSpent: vi.fn(async () => {}) }));

const { adminDb, read, resetDb, seed } = await import('@/test/fakeFirestore');
const { applyUberStatus, isRegression } = await import('./uberDeliverySync');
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
    expect(isRegression('dropoff', 'canceled')).toBe(false);
    expect(isRegression('dropoff', 'returned')).toBe(false);
    expect(isRegression(undefined, 'pending')).toBe(false);
    expect(isRegression('pickup_complete', 'dropoff')).toBe(false);
  });
});
