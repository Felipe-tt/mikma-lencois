import { beforeEach, describe, expect, it, vi } from 'vitest';

import { paths, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
const {
  appendUberRefundRequest,
  correctTrackingCode,
  deleteOrdersWithCosts,
  getOrderSnap,
  getOrderWithInternalCosts,
  listCancelledOrdersForCleanup,
} = await import('./repository.server');

const ID = 'ord_00000000abcd1234';

describe('orders/repository.server', () => {
  beforeEach(() => resetDb());

  it('getOrderSnap lê orders/{id}', async () => {
    seed(`orders/${ID}`, { status: 'paid' });
    const snap = await getOrderSnap(ID);
    expect(snap.exists).toBe(true);
    expect(snap.data()?.status).toBe('paid');
    expect((await getOrderSnap('ord_0000000000000000')).exists).toBe(false);
  });

  describe('correctTrackingCode', () => {
    const shipped = { status: 'shipped', delivery: { carrier: 'correios_pac', trackingCode: 'AA123456789BR' } };

    it('pedido que não existe', async () => {
      expect(await correctTrackingCode(ID, 'AB123456789BR')).toBe('NOT_FOUND');
    });

    it('pedido ainda não enviado não muda', async () => {
      seed(`orders/${ID}`, { ...shipped, status: 'paid' });
      expect(await correctTrackingCode(ID, 'AB123456789BR')).toBe('NOT_SHIPPED');
      expect((read(`orders/${ID}`)!.delivery as { trackingCode: string }).trackingCode).toBe('AA123456789BR');
    });

    it('entrega sem código (Uber) não muda', async () => {
      seed(`orders/${ID}`, { status: 'shipped', delivery: { carrier: 'uber' } });
      expect(await correctTrackingCode(ID, 'AB123456789BR')).toBe('NOT_MANUAL');
    });

    it('código fora do formato da transportadora', async () => {
      seed(`orders/${ID}`, shipped);
      expect(await correctTrackingCode(ID, 'XYZ')).toBe('INVALID');
    });

    it('troca o código e anota o anterior na timeline', async () => {
      seed(`orders/${ID}`, shipped);
      expect(await correctTrackingCode(ID, 'AB123456789BR')).toBe('OK');
      const order = read(`orders/${ID}`)!;
      expect((order.delivery as { trackingCode: string }).trackingCode).toBe('AB123456789BR');
      // Correção de código é nota da equipe: vai para interno/custos, não para o cliente.
      expect(JSON.stringify(read(`orders/${ID}/interno/custos`))).toContain('era AA123456789BR');
    });
  });

  it('limpeza de cancelados: lista só cancelados e apaga cada um com os custos', async () => {
    seed(`orders/${ID}`, { status: 'cancelled' });
    seed(`orders/${ID}/interno/custos`, { gatewayFeeCents: 1 });
    seed('orders/ord_1111111111111111', { status: 'paid' });
    const snap = await listCancelledOrdersForCleanup();
    expect(snap.docs.map(d => d.id)).toEqual([ID]);
    expect(await deleteOrdersWithCosts(snap.docs)).toBe(1);
    expect(paths(`orders/${ID}`)).toEqual([]);
    expect(read('orders/ord_1111111111111111')).toBeDefined();
  });

  it('reembolso da Uber: registra nos custos internos, não no pedido', async () => {
    seed(`orders/${ID}`, { status: 'delivered' });
    await appendUberRefundRequest(ID, { deliveryId: 'del_1234', ok: true });
    await appendUberRefundRequest(ID, { deliveryId: 'del_1234', ok: false });
    const [order, custos] = await getOrderWithInternalCosts(ID);
    expect(order.data()).toEqual({ status: 'delivered' });
    expect(custos.data()?.uberRefundRequests).toHaveLength(2);
  });
});
