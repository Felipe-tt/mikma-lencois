import { describe, expect, it } from 'vitest';

import { abacateCharge, previousFullRefund, orderCap, refundAmount } from './refund';

const order = {
  items: [
    { sku: 'a', quantity: 2, unitPrice: 10000 },
    { sku: 'b', quantity: 1, unitPrice: 20000 },
  ],
  // 400,00 em peças, 10% de desconto (360,00) + 21,90 de frete
  totalCents: 38190,
  delivery: { priceCents: 2190 },
};

describe('refundAmount', () => {
  it('pedido todo: o total pago, com frete', () => {
    expect(
      refundAmount(order, [
        { sku: 'a', quantity: 2 },
        { sku: 'b', quantity: 1 },
      ]),
    ).toEqual({ cents: 38190, inteira: true });
  });
  it('parte: o valor das peças com o desconto distribuído, sem frete', () => {
    expect(refundAmount(order, [{ sku: 'b', quantity: 1 }])).toEqual({ cents: 18000, inteira: false });
    expect(refundAmount(order, [{ sku: 'a', quantity: 1 }])).toEqual({ cents: 9000, inteira: false });
  });
});

describe('pedido devolvido em mais de uma vez', () => {
  const a = { type: 'devolucao', items: [{ sku: 'a', quantity: 2 }], estorno: { status: 'feito', cents: 18000 } };
  it('a última completa o total pago, com o frete', () => {
    expect(refundAmount(order, [{ sku: 'b', quantity: 1 }], [a])).toEqual({ cents: 20190, inteira: false });
  });
  it('troca ou devolução ainda sem o dinheiro não contam', () => {
    const only = { cents: 18000, inteira: false };
    expect(refundAmount(order, [{ sku: 'b', quantity: 1 }], [{ ...a, type: 'troca' }])).toEqual(only);
    expect(refundAmount(order, [{ sku: 'b', quantity: 1 }], [{ ...a, estorno: undefined }])).toEqual(only);
  });
});

describe('peça que veio de uma troca', () => {
  // 300,00 pagos no pedido anterior e 20,00 de frete neste.
  const replacement = {
    items: [{ sku: 'a', quantity: 2, unitPrice: 15000 }],
    totalCents: 2000,
    delivery: { priceCents: 2000 },
    troca: { creditoPagoCents: 30000 },
  };
  it('devolve o que foi pago nos dois pedidos, por PIX', () => {
    expect(refundAmount(replacement, [{ sku: 'a', quantity: 2 }])).toEqual({ cents: 32000, inteira: false });
    expect(refundAmount(replacement, [{ sku: 'a', quantity: 1 }])).toEqual({ cents: 15000, inteira: false });
  });
});

describe('abacateCharge', () => {
  it('PIX e cartão no site são transparentes; cartão na página da AbacatePay é checkout', () => {
    expect(abacateCharge({ method: 'pix', txId: 'pix_1', paidAt: 'x' })).toMatchObject({
      ok: true,
      kind: 'transparent',
      chargeId: 'pix_1',
    });
    expect(abacateCharge({ method: 'card', txId: 'card_1', paidAt: 'x' })).toMatchObject({
      ok: true,
      kind: 'transparent',
      chargeId: 'card_1',
    });
    expect(abacateCharge({ method: 'card', checkoutId: 'bill_1', paidAt: 'x' })).toMatchObject({
      ok: true,
      kind: 'checkout',
      chargeId: 'bill_1',
    });
  });
  it('pago por fora ou sem pagamento: não dá', () => {
    expect(abacateCharge({ method: 'pix', txId: 'p', paidAt: 'x', confirmedManuallyBy: 'u' }).ok).toBe(false);
    expect(abacateCharge({ method: 'pix', txId: 'p' }).ok).toBe(false);
  });
});

describe('orderCap', () => {
  it('cabe no que ainda não voltou', () => {
    expect(orderCap(38190, [], 38190)).toEqual({ ok: true });
    expect(orderCap(38190, [{ estorno: { status: 'feito', cents: 18000 } }], 9000)).toEqual({ ok: true });
  });
  it('outra devolução do pedido inteiro já feita ou em andamento: barra', () => {
    expect(orderCap(38190, [{ estorno: { status: 'feito', cents: 38190 } }], 38190)).toEqual({
      ok: false,
      restanteCents: 0,
    });
    expect(orderCap(38190, [{ estorno: { status: 'processando', cents: 30000 } }], 9000)).toEqual({
      ok: false,
      restanteCents: 8190,
    });
  });
  it('estorno que falhou ou sem estorno não conta', () => {
    expect(orderCap(38190, [{ estorno: { status: 'falhou', cents: 38190 } }, {}], 38190)).toEqual({ ok: true });
  });
});

describe('previousFullRefund', () => {
  it('sem estorno feito: segue', () => {
    expect(previousFullRefund(undefined, 'r1')).toBeNull();
    expect(previousFullRefund({ refundStatus: 'processing', refundForReturn: 'r1' }, 'r1')).toBeNull();
  });
  it('estorno desta devolução já confirmado: não devolve de novo', () => {
    expect(previousFullRefund({ refundStatus: 'done', refundForReturn: 'r1' }, 'r1')).toBe('desta');
  });
  it('pedido já estornado por outro caminho', () => {
    expect(previousFullRefund({ refundStatus: 'done' }, 'r1')).toBe('outro');
    expect(previousFullRefund({ refundStatus: 'done', refundForReturn: 'r2' }, 'r1')).toBe('outro');
  });
});
