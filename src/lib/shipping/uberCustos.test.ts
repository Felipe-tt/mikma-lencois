import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Custos e reembolsos da Uber vão para orders/{id}/interno/custos (só a
 * equipe lê), não para o pedido, que o cliente lê pelo Firestore.
 */
vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: vi.fn() }));
vi.mock('@/lib/push/notifyInApp', () => ({ notifyInApp: vi.fn() }));
vi.mock('@/lib/email/deliveryStatusEmail', () => ({ notifyCustomerDeliveryStatus: vi.fn() }));
vi.mock('@/lib/settings/settings', () => ({ getSettings: vi.fn() }));
vi.mock('@/lib/shipping/shippingPricing', () => ({ geocodeCep: vi.fn() }));
vi.mock('@/lib/shipping/routing', () => ({ fetchRoute: vi.fn() }));
vi.mock('@/lib/shipping/uberDirect', () => ({ uberGetDelivery: vi.fn(), uberPincode: vi.fn(), uberReturnId: vi.fn() }));
vi.mock('@/lib/shipping/uberProof', () => ({ saveUberProof: vi.fn() }));
vi.mock('@/lib/shipping/shippingLedger', () => ({ recordShippingSpent: vi.fn(async () => {}) }));

const { adminDb, read, resetDb, seed } = await import('@/test/fakeFirestore');
const { applyUberStatus, reconcileUberFees, recordUberRefund } = await import('./uberDeliverySync');
const { uberGetDelivery } = await import('@/lib/shipping/uberDirect');
const { recordShippingSpent } = await import('@/lib/shipping/shippingLedger');

const ORDER = 'orders/o1';
const COSTS_PATH = 'orders/o1/interno/custos';
const ref = () => adminDb.collection('orders').doc('o1') as unknown as FirebaseFirestore.DocumentReference;
const delivery = () => read(ORDER)?.delivery as Record<string, unknown>;

beforeEach(() => {
  resetDb();
  vi.clearAllMocks();
});

describe('custos da Uber fora do pedido', () => {
  it('reembolso da Uber vai para os custos, uma vez, mesmo com reembolso antigo no pedido', async () => {
    seed(ORDER, {
      status: 'delivered',
      items: [],
      delivery: { uberRefunds: [{ id: 'r0', at: 'x', uberCents: 1, partnerCents: 0, reasons: [] }] },
    });
    expect(await recordUberRefund(ref(), { id: 'r0' })).toBe(false);
    expect(await recordUberRefund(ref(), { id: 'r1', total_uber_refund: 500 })).toBe(true);
    expect(await recordUberRefund(ref(), { id: 'r1', total_uber_refund: 500 })).toBe(false);
    expect((read(COSTS_PATH)?.uberRefunds as Array<{ id: string }>).map(r => r.id)).toEqual(['r1']);
    expect((delivery().uberRefunds as unknown[]).length).toBe(1);
  });

  it('corrida cancelada e volta do pacote: ids e custo da ida nos custos', async () => {
    seed(ORDER, { status: 'shipped', items: [], delivery: { carrier: 'uber_direct', uberDirectDeliveryId: 'del_1' } });
    seed(COSTS_PATH, { shippingCostCents: 1500 });
    expect(await applyUberStatus(ref(), 'del_1', 'returned', { returnId: 'ret_1' })).toBe(true);
    expect(delivery().uberReturn).toMatchObject({ id: 'ret_1', fromDeliveryId: 'del_1', status: 'pending' });
    expect(delivery().uberReturn).not.toHaveProperty('fromShippingCostCents');
    expect(read(COSTS_PATH)?.uberReturnFees).toEqual({ ret_1: { fromShippingCostCents: 1500 } });

    seed(ORDER, { status: 'shipped', items: [], delivery: { carrier: 'uber_direct', uberDirectDeliveryId: 'del_2' } });
    expect(await applyUberStatus(ref(), 'del_2', 'canceled')).toBe(true);
    expect(read(COSTS_PATH)?.uberCanceledRides).toEqual([{ id: 'del_2', at: expect.any(String) }]);
    expect(delivery()).not.toHaveProperty('uberCanceledRides');
  });

  it('corrida cancelada: o pedido volta com a transportadora escolhida, não sem nenhuma', async () => {
    seed(ORDER, {
      status: 'shipped',
      items: [],
      selectedShipping: { carrier: 'uber_direct' },
      delivery: { carrier: 'uber_direct', uberDirectDeliveryId: 'del_3' },
    });
    expect(await applyUberStatus(ref(), 'del_3', 'canceled')).toBe(true);
    expect(read(ORDER)?.status).toBe('preparing');
    expect(delivery()).toMatchObject({ carrier: 'uber_direct', uberDirectDeliveryId: null });
  });

  it('custo final da corrida: conferido uma vez e gravado nos custos', async () => {
    seed(ORDER, {
      status: 'delivered',
      items: [],
      delivery: { carrier: 'uber_direct', uberDirectDeliveryId: 'del_1', uberLastStatus: 'delivered' },
    });
    seed(COSTS_PATH, { shippingCostCents: 1500 });
    vi.mocked(uberGetDelivery).mockResolvedValue({ status: 'delivered', fee: 1700 } as Awaited<
      ReturnType<typeof uberGetDelivery>
    >);
    await reconcileUberFees(ref());
    await reconcileUberFees(ref());
    expect(read(COSTS_PATH)).toMatchObject({
      shippingCostCents: 1500,
      uberFinalFeeCents: 1700,
      uberFeeCheckedFor: 'del_1',
    });
    expect(delivery()).not.toHaveProperty('uberFinalFeeCents');
    expect(recordShippingSpent).toHaveBeenCalledTimes(1);
    expect(recordShippingSpent).toHaveBeenCalledWith(200);
  });

  it('pedido antigo (custo da ida no pedido): volta conferida usa esse custo', async () => {
    seed(ORDER, {
      status: 'preparing',
      items: [],
      delivery: {
        uberSandbox: false,
        shippingCostCents: 1500,
        uberReturn: {
          id: 'ret_1',
          fromDeliveryId: 'del_1',
          status: 'delivered',
          startedAt: 'x',
          fromShippingCostCents: 1500,
        },
      },
    });
    vi.mocked(uberGetDelivery).mockImplementation(
      async (id: string) =>
        ({ status: 'delivered', fee: id === 'ret_1' ? 900 : 1600 }) as Awaited<ReturnType<typeof uberGetDelivery>>,
    );
    await reconcileUberFees(ref());
    await reconcileUberFees(ref());
    expect(read(COSTS_PATH)?.uberReturnFees).toEqual({ ret_1: { feeCents: 900, fromFeeCents: 1600 } });
    expect(recordShippingSpent).toHaveBeenCalledTimes(1);
    expect(recordShippingSpent).toHaveBeenCalledWith(900 + 100);
  });
});

describe('ligação da loja ao entregador', () => {
  const courier = { name: 'João', public_phone_info: { phone_number: '+5511999990000', pin_code: '1234' } };

  it('não vai para o pedido; fica nos custos com o id da corrida', async () => {
    const { courierUpdate, saveCourierCall } = await import('./uberDeliverySync');
    const upd = courierUpdate(courier, null, {});
    expect(upd['delivery.courierCallPhone']).toBeUndefined();
    expect(upd['delivery.courierCallPin']).toBeUndefined();
    seed(COSTS_PATH, { realPriceCents: 1500 });
    await saveCourierCall(ref(), courier, 'del_1');
    expect(read(COSTS_PATH)).toEqual({
      realPriceCents: 1500,
      courierCall: { deliveryId: 'del_1', phone: '+5511999990000', pin: '1234' },
    });
    // Outra corrida sem código: não herda o código da anterior.
    await saveCourierCall(ref(), { public_phone_info: { phone_number: '+5511888880000' } }, 'del_2');
    expect(read(COSTS_PATH)?.courierCall).toEqual({ deliveryId: 'del_2', phone: '+5511888880000' });
  });
});
