import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/admin', () => ({ adminDb: {} }));

const { ledgerFromOrders, freeShippingSuspended, uberSpentCents } = await import('./shipping-ledger');

describe('ledgerFromOrders', () => {
  it('sem pedidos o caixa fica zerado', () => {
    expect(ledgerFromOrders([])).toEqual({ collectedCents: 0, spentCents: 0 });
  });

  it('pedido pago com estorno total não conta o frete (voltou ao cliente)', () => {
    const r = ledgerFromOrders([
      { status: 'delivered', shippingCents: 1500, payment: { refundStatus: 'done' } },
      { status: 'delivered', shippingCents: 800, payment: { refundStatus: 'pending' } },
    ]);
    expect(r.collectedCents).toBe(800);
  });

  it('conta o frete de pedido pago e não o de pendente, expirado ou cancelado', () => {
    const r = ledgerFromOrders([
      { status: 'paid', shippingCents: 1000 },
      { status: 'delivered', shippingCents: 500 },
      { status: 'pending_payment', shippingCents: 700 },
      { status: 'payment_expired', shippingCents: 700 },
      { status: 'cancelled', shippingCents: 700 },
    ]);
    expect(r.collectedCents).toBe(1500);
  });

  it('pedido de teste não entra', () => {
    const r = ledgerFromOrders([
      { status: 'paid', shippingCents: 1000, payment: { abacateSandbox: true } },
      { status: 'shipped', delivery: { carrier: 'uber_direct', shippingCostCents: 900, uberSandbox: true } },
    ]);
    expect(r).toEqual({ collectedCents: 0, spentCents: 0 });
  });

  it('custo gravado no despacho conta mesmo se o pedido foi cancelado depois', () => {
    const r = ledgerFromOrders([
      { status: 'cancelled', delivery: { carrier: 'uber_direct', shippingCostCents: 1200 } },
    ]);
    expect(r.spentCents).toBe(1200);
  });

  it('pedido antigo enviado pelos Correios usa o valor cotado como custo', () => {
    const r = ledgerFromOrders([
      { status: 'shipped', delivery: { carrier: 'correios_pac', realPriceCents: 2500 } },
      { status: 'paid', delivery: { carrier: 'correios_pac', realPriceCents: 2500 } },
    ]);
    expect(r.spentCents).toBe(2500);
  });
});

describe('freeShippingSuspended', () => {
  it('suspende quando o prejuízo chega no teto', () => {
    expect(freeShippingSuspended({ freeShippingMaxLossCents: 50000 }, -50000)).toBe(true);
    expect(freeShippingSuspended({ freeShippingMaxLossCents: 50000 }, -49999)).toBe(false);
  });
  it('teto 0 ou saldo desconhecido nunca suspende', () => {
    expect(freeShippingSuspended({ freeShippingMaxLossCents: 0 }, -999999)).toBe(false);
    expect(freeShippingSuspended({ freeShippingMaxLossCents: 50000 }, undefined)).toBe(false);
  });
});

describe('uberSpentCents', () => {
  it('usa o valor final conferido no lugar do cotado', () => {
    expect(uberSpentCents({ shippingCostCents: 1740, uberFinalFeeCents: 1910 })).toBe(1910);
    expect(uberSpentCents({ shippingCostCents: 1740 })).toBe(1740);
  });
  it('pacote devolvido sem novo despacho: ida e volta, sem contar o cotado de novo', () => {
    expect(
      uberSpentCents({
        shippingCostCents: 1740,
        uberDirectDeliveryId: null,
        uberReturn: { fromDeliveryId: 'del_1', fromShippingCostCents: 1740, fromFeeCents: 1800, feeCents: 1230 },
      }),
    ).toBe(3030);
  });
  it('pacote devolvido e despachado de novo: soma as três corridas', () => {
    expect(
      uberSpentCents({
        shippingCostCents: 1500,
        uberDirectDeliveryId: 'del_2',
        uberFinalFeeCents: 1600,
        uberReturn: { fromDeliveryId: 'del_1', fromShippingCostCents: 1740, feeCents: 1230 },
      }),
    ).toBe(1740 + 1230 + 1600);
  });
  it('entra na conta do caixa refeito', () => {
    const r = ledgerFromOrders([
      { status: 'delivered', delivery: { carrier: 'uber_direct', shippingCostCents: 1740, uberFinalFeeCents: 1910 } },
    ]);
    expect(r.spentCents).toBe(1910);
  });
});
