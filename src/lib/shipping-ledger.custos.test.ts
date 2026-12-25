import { beforeEach, describe, expect, it, vi } from 'vitest';

import { paths, read, reads, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';
import { comCustosInternos, type CustosInternos } from '@/lib/orders/custosInternos';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
const { ledgerFromOrders, recomputeShippingLedger } = await import('./shipping-ledger');

type Order = Parameters<typeof ledgerFromOrders>[0][number];

/** A conta antiga: todos os pedidos, cada um com os custos internos por cima. */
function somaDeTodos() {
  const orders = paths('orders/')
    .filter(p => p.split('/').length === 2)
    .map(p => {
      const o = read(p) as Order;
      const c = read(`${p}/interno/custos`) as CustosInternos | undefined;
      return o.delivery ? { ...o, delivery: comCustosInternos(o.delivery, c) } : o;
    });
  return ledgerFromOrders(orders);
}

describe('recomputeShippingLedger', () => {
  beforeEach(() => resetDb());

  it('soma o custo do documento de custos e o legado do pedido', async () => {
    seed('orders/novo', { status: 'delivered', shippingCents: 2000, delivery: { carrier: 'correios_pac' } });
    seed('orders/novo/interno/custos', { realPriceCents: 1800, shippingCostCents: 1800 });
    seed('orders/antigo', {
      status: 'delivered',
      shippingCents: 1000,
      delivery: { carrier: 'correios_pac', shippingCostCents: 900 },
    });
    // Custos de pedido apagado não contam.
    seed('orders/apagado/interno/custos', { shippingCostCents: 5000 });
    const r = await recomputeShippingLedger();
    expect(r).toMatchObject({ collectedCents: 3000, spentCents: 2700, balanceCents: 300 });
    expect(read('stats/shipping-ledger')).toMatchObject({ collectedCents: 3000, spentCents: 2700 });
  });

  it('dá o mesmo que somar todos os pedidos, sem ler PIX vencido nem pedido sem despacho', async () => {
    // Pagos, com e sem custos internos.
    seed('orders/pago', { status: 'paid', shippingCents: 1500, delivery: { carrier: 'uber_direct' } });
    seed('orders/pago/interno/custos', { realPriceCents: 1500 });
    seed('orders/uber', {
      status: 'delivered',
      shippingCents: 0,
      delivery: { carrier: 'uber_direct', uberDirectDeliveryId: 'd1' },
    });
    seed('orders/uber/interno/custos', { shippingCostCents: 2200, uberFinalFeeCents: 2500 });
    // Antigo: custo cotado no pedido, taxa final gravada depois nos custos.
    seed('orders/uberAntigo', {
      status: 'shipped',
      shippingCents: 900,
      delivery: { carrier: 'uber_direct', shippingCostCents: 1100, uberDirectDeliveryId: 'd2' },
    });
    seed('orders/uberAntigo/interno/custos', { uberFinalFeeCents: 1300 });
    // Manual antigo sem custo de despacho: vale o cotado dos custos internos.
    seed('orders/manual', { status: 'delivered', shippingCents: 1200, delivery: { carrier: 'correios_pac' } });
    seed('orders/manual/interno/custos', { realPriceCents: 1400 });
    seed('orders/manualPedido', {
      status: 'shipped',
      shippingCents: 800,
      delivery: { carrier: 'jadlog_package', realPriceCents: 750 },
    });
    // Despachados e cancelados: a transportadora cobrou.
    seed('orders/cancNovo', { status: 'cancelled', shippingCents: 1000, delivery: { carrier: 'uber_direct' } });
    seed('orders/cancNovo/interno/custos', { realPriceCents: 1000, shippingCostCents: 1700 });
    seed('orders/cancAntigo', {
      status: 'cancelled',
      shippingCents: 1000,
      delivery: { carrier: 'correios_sedex', shippingCostCents: 600 },
    });
    // Teste (sandbox) não entra.
    seed('orders/sandbox', {
      status: 'delivered',
      shippingCents: 500,
      payment: { abacateSandbox: true },
      delivery: { carrier: 'uber_direct', uberSandbox: true },
    });
    seed('orders/sandbox/interno/custos', { shippingCostCents: 999 });
    // Não entram e não devem ser lidos.
    for (let i = 0; i < 20; i++) {
      seed(`orders/pix${i}`, {
        status: i % 2 ? 'payment_expired' : 'pending_payment',
        shippingCents: 1000,
        delivery: { carrier: 'correios_pac' },
      });
      seed(`orders/pix${i}/interno/custos`, { realPriceCents: 1000, timeline: [] });
    }

    const esperado = somaDeTodos();
    expect(esperado.spentCents).toBeGreaterThan(0);
    reads.docs = 0;
    expect(await recomputeShippingLedger()).toMatchObject(esperado);
    expect(read('stats/shipping-ledger')).toMatchObject(esperado);
    // 6 pagos + 1 cancelado antigo + 3 custos com despacho + 1 pedido + 4 custos lidos à parte.
    expect(reads.docs).toBe(15);
  });

  it('conta a coleta da troca pela Uber, que coleta-uber soma ao chamar o entregador', async () => {
    seed('orders/o1', {
      status: 'delivered',
      shippingCents: 2000,
      delivery: { carrier: 'uber_direct', uberDirectDeliveryId: 'd1' },
    });
    seed('orders/o1/interno/custos', { shippingCostCents: 1500 });
    seed('returns/r1', { orderId: 'o1', coletaUber: { deliveryId: 'c1', feeCents: 1200, sandbox: false } });
    // Teste da Uber e troca sem coleta não entram.
    seed('returns/r2', { orderId: 'o1', coletaUber: { deliveryId: 'c2', feeCents: 999, sandbox: true } });
    seed('returns/r3', { orderId: 'o1' });
    expect(await recomputeShippingLedger()).toMatchObject({
      collectedCents: 2000,
      spentCents: 2700,
      balanceCents: -700,
    });
  });

  it('coleta nova: o valor vem dos custos internos da troca, sem ler os de troca sem coleta', async () => {
    seed('orders/o1', {
      status: 'delivered',
      shippingCents: 2000,
      delivery: { carrier: 'uber_direct', uberDirectDeliveryId: 'd1' },
    });
    seed('orders/o1/interno/custos', { shippingCostCents: 1500 });
    seed('returns/nova', { orderId: 'o1', coletaUber: { deliveryId: 'c1' } });
    seed('returns/nova/interno/custos', { coletaDeliveryId: 'c1', coletaFeeCents: 1200, coletaSandbox: false });
    // Teste da Uber, custo de corrida antiga e troca antiga.
    seed('returns/teste', { orderId: 'o1', coletaUber: { deliveryId: 'c2' } });
    seed('returns/teste/interno/custos', { coletaDeliveryId: 'c2', coletaFeeCents: 999, coletaSandbox: true });
    seed('returns/trocada', { orderId: 'o1', coletaUber: { deliveryId: 'c4', feeCents: 300, sandbox: false } });
    seed('returns/trocada/interno/custos', { coletaDeliveryId: 'c3', coletaFeeCents: 5000, coletaSandbox: false });
    // Coleta cancelada (sem coletaUber): custo que sobrou não conta.
    seed('returns/cancelada', { orderId: 'o1' });
    seed('returns/cancelada/interno/custos', { coletaDeliveryId: 'c5', coletaFeeCents: 7000, coletaSandbox: false });
    expect(await recomputeShippingLedger()).toMatchObject({ collectedCents: 2000, spentCents: 3000 });
  });

  it('sem pedido nenhum fica zerado e não chama getAll vazio', async () => {
    expect(await recomputeShippingLedger()).toMatchObject({ collectedCents: 0, spentCents: 0, balanceCents: 0 });
  });
});
