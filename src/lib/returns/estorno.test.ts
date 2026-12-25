import { describe, expect, it } from 'vitest';

import { cobrancaAbacate, estornoTotalAnterior, tetoDoPedido, valorDaDevolucao } from './estorno';

const order = {
  items: [
    { sku: 'a', quantity: 2, unitPrice: 10000 },
    { sku: 'b', quantity: 1, unitPrice: 20000 },
  ],
  // 400,00 em peças, 10% de desconto (360,00) + 21,90 de frete
  totalCents: 38190,
  delivery: { priceCents: 2190 },
};

describe('valorDaDevolucao', () => {
  it('pedido todo: o total pago, com frete', () => {
    expect(
      valorDaDevolucao(order, [
        { sku: 'a', quantity: 2 },
        { sku: 'b', quantity: 1 },
      ]),
    ).toEqual({ cents: 38190, inteira: true });
  });
  it('parte: o valor das peças com o desconto distribuído, sem frete', () => {
    expect(valorDaDevolucao(order, [{ sku: 'b', quantity: 1 }])).toEqual({ cents: 18000, inteira: false });
    expect(valorDaDevolucao(order, [{ sku: 'a', quantity: 1 }])).toEqual({ cents: 9000, inteira: false });
  });
});

describe('cobrancaAbacate', () => {
  it('PIX e cartão no site são transparentes; cartão na página da AbacatePay é checkout', () => {
    expect(cobrancaAbacate({ method: 'pix', txId: 'pix_1', paidAt: 'x' })).toMatchObject({
      ok: true,
      kind: 'transparent',
      chargeId: 'pix_1',
    });
    expect(cobrancaAbacate({ method: 'card', txId: 'card_1', paidAt: 'x' })).toMatchObject({
      ok: true,
      kind: 'transparent',
      chargeId: 'card_1',
    });
    expect(cobrancaAbacate({ method: 'card', checkoutId: 'bill_1', paidAt: 'x' })).toMatchObject({
      ok: true,
      kind: 'checkout',
      chargeId: 'bill_1',
    });
  });
  it('pago por fora ou sem pagamento: não dá', () => {
    expect(cobrancaAbacate({ method: 'pix', txId: 'p', paidAt: 'x', confirmedManuallyBy: 'u' }).ok).toBe(false);
    expect(cobrancaAbacate({ method: 'pix', txId: 'p' }).ok).toBe(false);
  });
});

describe('tetoDoPedido', () => {
  it('cabe no que ainda não voltou', () => {
    expect(tetoDoPedido(38190, [], 38190)).toEqual({ ok: true });
    expect(tetoDoPedido(38190, [{ estorno: { status: 'feito', cents: 18000 } }], 9000)).toEqual({ ok: true });
  });
  it('outra devolução do pedido inteiro já feita ou em andamento: barra', () => {
    expect(tetoDoPedido(38190, [{ estorno: { status: 'feito', cents: 38190 } }], 38190)).toEqual({
      ok: false,
      restanteCents: 0,
    });
    expect(tetoDoPedido(38190, [{ estorno: { status: 'processando', cents: 30000 } }], 9000)).toEqual({
      ok: false,
      restanteCents: 8190,
    });
  });
  it('estorno que falhou ou sem estorno não conta', () => {
    expect(tetoDoPedido(38190, [{ estorno: { status: 'falhou', cents: 38190 } }, {}], 38190)).toEqual({ ok: true });
  });
});

describe('estornoTotalAnterior', () => {
  it('sem estorno feito: segue', () => {
    expect(estornoTotalAnterior(undefined, 'r1')).toBeNull();
    expect(estornoTotalAnterior({ refundStatus: 'processing', refundForReturn: 'r1' }, 'r1')).toBeNull();
  });
  it('estorno desta devolução já confirmado: não devolve de novo', () => {
    expect(estornoTotalAnterior({ refundStatus: 'done', refundForReturn: 'r1' }, 'r1')).toBe('desta');
  });
  it('pedido já estornado por outro caminho', () => {
    expect(estornoTotalAnterior({ refundStatus: 'done' }, 'r1')).toBe('outro');
    expect(estornoTotalAnterior({ refundStatus: 'done', refundForReturn: 'r2' }, 'r1')).toBe('outro');
  });
});
