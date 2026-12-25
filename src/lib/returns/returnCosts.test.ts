import { describe, expect, it } from 'vitest';

import { pickupWithCosts, pickupCosts } from './returnCosts';

describe('custosDaColeta', () => {
  it('guarda a corrida, o valor e o modo de teste', () => {
    expect(pickupCosts('c1', 1500, false)).toEqual({
      coletaDeliveryId: 'c1',
      coletaFeeCents: 1500,
      coletaSandbox: false,
    });
  });
  it('sem valor da Uber, não grava valor', () => {
    expect(pickupCosts('c1', undefined, true)).toEqual({ coletaDeliveryId: 'c1', coletaSandbox: true });
  });
});

describe('coletaComCustos', () => {
  it('sem coleta, nada', () => {
    expect(pickupWithCosts(undefined, { coletaDeliveryId: 'c1', coletaFeeCents: 1 })).toBeUndefined();
  });
  it('troca nova: valor e teste vêm dos custos internos', () => {
    expect(
      pickupWithCosts(
        { deliveryId: 'c1', status: 'pickup' },
        { coletaDeliveryId: 'c1', coletaFeeCents: 1500, coletaSandbox: false },
      ),
    ).toEqual({ deliveryId: 'c1', status: 'pickup', feeCents: 1500, sandbox: false });
  });
  it('troca antiga: fica o que estava em coletaUber', () => {
    expect(pickupWithCosts({ deliveryId: 'c1', feeCents: 900, sandbox: true }, null)).toEqual({
      deliveryId: 'c1',
      feeCents: 900,
      sandbox: true,
    });
  });
  it('custo de outra corrida não vale', () => {
    expect(
      pickupWithCosts({ deliveryId: 'c2', feeCents: 900 }, { coletaDeliveryId: 'c1', coletaFeeCents: 1500 }),
    ).toEqual({ deliveryId: 'c2', feeCents: 900 });
  });
  it('documento novo vale mais que o antigo da mesma corrida', () => {
    expect(
      pickupWithCosts(
        { deliveryId: 'c1', feeCents: 900, sandbox: true },
        { coletaDeliveryId: 'c1', coletaFeeCents: 1500, coletaSandbox: false },
      ),
    ).toEqual({ deliveryId: 'c1', feeCents: 1500, sandbox: false });
  });
});
