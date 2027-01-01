import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, paths, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
vi.mock('@/lib/inventory/revalidateStock', () => ({ revalidateOrderStock: () => {} }));
const confirmOrderPaid = vi.fn(async (..._a: unknown[]) => true);
vi.mock('@/lib/orders/confirmPayment', () => ({ confirmOrderPaid }));
const notifyCustomer = vi.fn(async (..._a: unknown[]) => 'enviado');
vi.mock('@/lib/returns/notifyCustomer', () => ({ notifyCustomer }));
const { PATCH, POST } = await import('./route');

const create = () =>
  POST(apiReq('/api/painel/trocas/r1/reenvio', { token: 'vendedor' }), { params: Promise.resolve({ returnId: 'r1' }) });
const release = () =>
  PATCH(apiReq('/api/painel/trocas/r1/reenvio', { token: 'vendedor', method: 'PATCH' }), {
    params: Promise.resolve({ returnId: 'r1' }),
  });
const variant = { id: 'casal', size: 'Casal' };
const shipping = {
  carrier: 'correios_pac',
  label: 'PAC',
  priceCents: 2000,
  realPriceCents: 1800,
  estimatedDays: 5,
  uberSandbox: false,
};
const newOrder = () => read(paths('orders/').find(p => p !== 'orders/origem')!)!;

describe('POST /api/painel/trocas/[returnId]/reenvio: crédito pago da troca', () => {
  beforeEach(() => {
    resetDb();
    confirmOrderPaid.mockClear();
    notifyCustomer.mockClear();
    seed('inventory/lencol_casal', { quantity: 5, reserved: 0 });
  });

  const troca = (saldoCents: number) => ({
    orderId: 'origem',
    userId: 'cliente1',
    type: 'troca',
    status: 'aprovada',
    items: [{ sku: 'edredom_casal', productId: 'edredom', productName: 'Edredom', variant, quantity: 1 }],
    novos: [
      {
        no: 'edredom_casal',
        sku: 'lencol_casal',
        productId: 'lencol',
        productName: 'Lençol',
        variant,
        quantity: 1,
        unitPrice: 30000,
      },
    ],
    freteNovo: shipping,
    freteCents: 2000,
    saldoCents,
  });
  const original = (extra: Record<string, unknown> = {}) => ({
    userId: 'cliente1',
    status: 'delivered',
    address: { cep: '89010000' },
    items: [
      { sku: 'edredom_casal', productId: 'edredom', productName: 'Edredom', variant, quantity: 1, unitPrice: 30000 },
    ],
    productsCents: 30000,
    discountCents: 0,
    totalCents: 32000,
    shippingCents: 2000,
    payment: { method: 'pix' },
    ...extra,
  });

  it('peça devolvida paga cheia: o pedido novo guarda o crédito pago inteiro', async () => {
    seed('orders/origem', original());
    seed('returns/r1', troca(2000));
    expect((await create()).status).toBe(200);
    const o = newOrder();
    expect(o.discountCents).toBe(30000);
    expect((o.troca as { creditoPagoCents: number }).creditoPagoCents).toBe(30000);
  });

  it('peça devolvida comprada com 50%: o crédito pago é só a metade', async () => {
    seed('orders/origem', original({ discountCents: 15000, couponDiscountCents: 15000, totalCents: 17000 }));
    seed('returns/r1', troca(2000));
    expect((await create()).status).toBe(200);
    expect((newOrder().troca as { creditoPagoCents: number }).creditoPagoCents).toBe(15000);
  });

  it('pedido da peça nova que venceu sem pagamento: cria outro e avisa; o que ainda vale não duplica', async () => {
    seed('orders/origem', original());
    seed('returns/r1', { ...troca(2000), avisos: { aprovada: 'x', pagar: 'x' } });
    const { orderId } = await (await create()).json();
    expect((await (await create()).json()).orderId).toBe(orderId);

    seed(`orders/${orderId}`, { ...read(`orders/${orderId}`), status: 'cancelled' });
    notifyCustomer.mockClear();
    const again = await (await create()).json();
    expect(again.orderId).not.toBe(orderId);
    expect(read('returns/r1')!.reenvioOrderId).toBe(again.orderId);
    expect(read('returns/r1')!.avisos).toEqual({ aprovada: 'x' });
    expect(notifyCustomer).toHaveBeenCalledWith('r1', 'pagar');
  });

  it('cancelado depois de pago: não cria outro pedido', async () => {
    seed('orders/origem', original());
    seed('orders/nova', { status: 'cancelled', payment: { paidAt: 'x' } });
    seed('returns/r1', { ...troca(2000), reenvioOrderId: 'nova' });
    expect((await (await create()).json()).orderId).toBe('nova');
  });

  it('concluir com a peça nova por pagar: tira a trava sem registrar pagamento', async () => {
    seed('orders/nova', { status: 'pending_payment', troca: { aguardandoPecas: true }, timeline: [] });
    seed('returns/r1', { ...troca(2000), status: 'concluida', reenvioOrderId: 'nova' });
    expect(await (await release()).json()).toMatchObject({ situacao: 'aguardando' });
    expect(read('orders/nova')).toMatchObject({ troca: { aguardandoPecas: false }, timeline: [] });
  });

  it('concluir com a peça nova já cancelada: o valor do pedido anterior fica a devolver', async () => {
    seed('orders/nova', {
      status: 'cancelled',
      totalCents: 0,
      payment: { paidAt: 'x' },
      troca: { aguardandoPecas: true, creditoPagoCents: 18990 },
    });
    seed('returns/r1', { ...troca(0), status: 'concluida', reenvioOrderId: 'nova' });
    expect(await (await release()).json()).toMatchObject({ situacao: 'cancelado' });
    expect(read('orders/nova')).toMatchObject({
      troca: { aguardandoPecas: false },
      payment: { refundStatus: 'pending' },
    });
  });

  it('concluir com a peça nova vencida: diz que venceu', async () => {
    seed('orders/nova', { status: 'cancelled', troca: { aguardandoPecas: true } });
    seed('returns/r1', { ...troca(2000), status: 'concluida', reenvioOrderId: 'nova' });
    expect(await (await release()).json()).toMatchObject({ situacao: 'venceu' });
  });
});
