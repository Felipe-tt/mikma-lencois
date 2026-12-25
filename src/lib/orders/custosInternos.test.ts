import { describe, expect, it } from 'vitest';

import { withInternalCosts, paidOutside } from './custosInternos';

describe('comCustosInternos', () => {
  it('pedido antigo, sem documento de custos: fica o que está no pedido', () => {
    const d = { carrier: 'correios_pac', priceCents: 0, realPriceCents: 2500, shippingCostCents: 2400 };
    expect(withInternalCosts(d, null)).toEqual(d);
  });

  it('pedido novo: custos vêm do documento e valem mais que o pedido', () => {
    const r = withInternalCosts(
      { carrier: 'uber_direct', priceCents: 0, shippingCostCents: 1 },
      { realPriceCents: 1800, shippingCostCents: 1900, uberFinalFeeCents: 2100, uberFeeCheckedFor: 'del_1' },
    );
    expect(r).toMatchObject({
      carrier: 'uber_direct',
      priceCents: 0,
      realPriceCents: 1800,
      shippingCostCents: 1900,
      uberFinalFeeCents: 2100,
      uberFeeCheckedFor: 'del_1',
    });
  });

  it('listas somam o pedido antigo e o documento novo', () => {
    const r = withInternalCosts(
      { uberCanceledRides: [{ id: 'del_a', at: '1' }] },
      { uberCanceledRides: [{ id: 'del_b', at: '2' }] },
    );
    expect(r.uberCanceledRides?.map(x => x.id)).toEqual(['del_a', 'del_b']);
    expect(r.uberRefunds).toBeUndefined();
  });

  it('volta do pacote: valores só da volta atual (pelo id)', () => {
    const ret = { id: 'ret_2', fromDeliveryId: 'del_1', status: 'delivered', startedAt: 'x' };
    const r = withInternalCosts(
      { uberReturn: ret },
      { uberReturnFees: { ret_1: { feeCents: 999 }, ret_2: { fromShippingCostCents: 1500, feeCents: 800 } } },
    );
    expect(r.uberReturn).toEqual({ ...ret, fromShippingCostCents: 1500, feeCents: 800 });
    // Volta antiga com valores no pedido e nada no documento: mantém.
    const antiga = { ...ret, feeCents: 700 };
    expect(withInternalCosts({ uberReturn: antiga }, {}).uberReturn).toEqual(antiga);
  });
});

describe('ligação do entregador e pagamento por fora', () => {
  it('ligação só aparece para a corrida atual', () => {
    const call = { deliveryId: 'del_1', phone: '+5511999990000', pin: '1234' };
    expect(withInternalCosts({ uberDirectDeliveryId: 'del_1' }, { courierCall: call })).toMatchObject({
      courierCallPhone: '+5511999990000',
      courierCallPin: '1234',
    });
    const other = withInternalCosts({ uberDirectDeliveryId: 'del_2' }, { courierCall: call });
    expect(other.courierCallPhone).toBeUndefined();
    expect(other.courierCallPin).toBeUndefined();
  });

  it('pedido antigo com a ligação no próprio pedido continua com ela', () => {
    expect(
      withInternalCosts({ uberDirectDeliveryId: 'del_1', courierCallPhone: '+551100', courierCallPin: '9' }, null),
    ).toMatchObject({ courierCallPhone: '+551100', courierCallPin: '9' });
  });

  it('pagoPorFora: pedido novo (booleano) e antigo (uid no pedido)', () => {
    expect(paidOutside({ confirmedManually: true })).toBe(true);
    expect(paidOutside({ confirmedManuallyBy: 'uid1' })).toBe(true);
    expect(paidOutside({})).toBe(false);
    expect(paidOutside(undefined)).toBe(false);
  });
});
