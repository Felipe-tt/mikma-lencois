import { describe, expect, it } from 'vitest';

import {
  csvCell,
  fullyRefunded,
  periodStartBr,
  periodRangeBr,
  monthNameBr,
  saleMs,
  orderParts,
  salesSummary,
  salesTodayAndMonth,
} from './report';

const item = (productId: string, unitPrice: number, quantity = 1) => ({
  productId,
  productName: `Lençol ${productId}`,
  unitPrice,
  quantity,
});

describe('salesSummary', () => {
  it('soma em centavos e desconta devoluções', () => {
    const r = salesSummary([
      { items: [item('a', 20000)], totalCents: 22000, payment: { partialRefundCents: 5000 } },
      { items: [item('b', 10000, 2)], totalCents: 19000, discountCents: 2000, payment: {} },
    ]);
    expect(r.revenue).toBe(36000);
    expect(r.refundedCents).toBe(5000);
    expect(r.orders).toBe(2);
    expect(r.avgTicket).toBe(18000);
    expect(r.productsCents).toBe(40000);
    expect(r.shippingCents).toBe(3000);
    expect(r.discountCents).toBe(2000);
  });

  it('pedido de teste não entra em nada', () => {
    const r = salesSummary([{ items: [item('a', 20000)], totalCents: 20000, payment: { abacateSandbox: true } }]);
    expect(r).toMatchObject({ revenue: 0, orders: 0, productsCents: 0, topProducts: [] });
  });

  it('troca soma só a diferença paga e não vira pedido nem venda de peça', () => {
    const r = salesSummary([
      { items: [item('a', 20000)], totalCents: 22000, payment: {} },
      // Peça nova de R$ 250 com R$ 20 de frete; as devolvidas valiam R$ 200.
      { items: [item('b', 25000)], totalCents: 7000, discountCents: 20000, troca: { origemOrderId: 'x' }, payment: {} },
    ]);
    expect(r.revenue).toBe(29000);
    expect(r.orders).toBe(1);
    expect(r.topProducts).toEqual([{ name: 'Lençol a', qty: 1, revenue: 20000 }]);
    expect(r.productsCents + r.shippingCents - r.discountCents).toBe(29000);
    expect(r.discountCents).toBe(0);
  });

  it('ticket médio fica em centavos inteiros', () => {
    const r = salesSummary([
      { items: [item('a', 10000)], totalCents: 10000 },
      { items: [item('a', 10000)], totalCents: 10000 },
      { items: [item('a', 10001)], totalCents: 10001 },
    ]);
    expect(Number.isInteger(r.avgTicket)).toBe(true);
  });
});

describe('devolução total', () => {
  it('pedido estornado inteiro, ainda pago ou entregue, não é venda', () => {
    const r = salesSummary([
      { items: [item('a', 20000)], totalCents: 22000, payment: { refundStatus: 'done' } },
      { items: [item('b', 10000)], totalCents: 10000, payment: { partialRefundCents: 4000 } },
      { items: [item('c', 5000)], totalCents: 5000, payment: { partialRefundCents: 5000 } },
    ]);
    expect(r.orders).toBe(1);
    expect(r.revenue).toBe(6000);
    expect(r.avgTicket).toBe(6000);
    expect(r.refundedCents).toBe(31000);
    // A conta da tela fecha: produtos menos o devolvido das vendas que ficaram.
    expect(r.fullyRefundedCents).toBe(27000);
    expect(r.productsCents - (r.refundedCents - r.fullyRefundedCents)).toBe(r.revenue);
    expect(r.productsCents).toBe(10000);
    expect(r.topProducts.map(p => p.name)).toEqual(['Lençol b']);
  });

  it('estornadoInteiro', () => {
    expect(fullyRefunded({ totalCents: 100, payment: { refundStatus: 'done' } })).toBe(true);
    expect(fullyRefunded({ totalCents: 100, payment: { partialRefundCents: 100 } })).toBe(true);
    expect(fullyRefunded({ totalCents: 100, payment: { partialRefundCents: 99 } })).toBe(false);
    expect(fullyRefunded({ totalCents: 100, payment: { refundStatus: 'pending' } })).toBe(false);
    // Troca sem nada a pagar não é "devolvida".
    expect(fullyRefunded({ totalCents: 0, payment: {} })).toBe(false);
  });
});

describe('saleMs', () => {
  const paidAt = Date.parse('2026-12-01T03:10:00Z');
  it('usa o pagamento (Timestamp), não a criação', () => {
    const ts = { seconds: paidAt / 1000, nanoseconds: 0, toMillis: () => paidAt };
    expect(saleMs({ createdAt: '2026-11-30T20:00:00Z', payment: { paidAt: ts } })).toBe(paidAt);
    expect(saleMs({ createdAt: '2026-11-30T20:00:00Z', payment: { paidAt: { seconds: paidAt / 1000 } } })).toBe(paidAt);
  });
  it('sem paidAt cai no createdAt', () => {
    expect(saleMs({ createdAt: '2026-11-30T20:00:00.000Z', payment: {} })).toBe(Date.parse('2026-11-30T20:00:00Z'));
    expect(saleMs({})).toBe(0);
  });
});

describe('orderParts', () => {
  it('taxa do cartão não entra como frete', () => {
    // R$ 200 de produtos, R$ 20 de frete, R$ 9 de taxa do cartão.
    const o = { items: [item('a', 20000)], totalCents: 22900, payment: { method: 'card', cardFeeCents: 900 } };
    expect(orderParts(o)).toEqual({ produtos: 20000, frete: 2000, desconto: 0, taxaCartao: 900 });
    const r = salesSummary([o]);
    expect(r.shippingCents).toBe(2000);
    expect(r.cardFeeCents).toBe(900);
    expect(r.productsCents + r.shippingCents + r.cardFeeCents - r.discountCents).toBe(22900);
  });

  it('PIX não tem taxa do cartão', () => {
    expect(
      orderParts({ items: [item('a', 20000)], totalCents: 22000, payment: { method: 'pix', cardFeeCents: 900 } })
        .taxaCartao,
    ).toBe(0);
  });

  it('troca sem nada a pagar fica zerada', () => {
    expect(orderParts({ items: [item('b', 15000)], totalCents: 0, discountCents: 17000, troca: {} })).toEqual({
      produtos: 0,
      frete: 0,
      desconto: 0,
      taxaCartao: 0,
    });
  });
});

describe('csvCell', () => {
  it('texto que vira fórmula no Excel fica como texto', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+5511')).toBe("'+5511");
    expect(csvCell('-1')).toBe("'-1");
    expect(csvCell('@SOMA')).toBe("'@SOMA");
  });
  it('aspas, ponto e vírgula e quebra de linha', () => {
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('a\nb')).toBe('"a\nb"');
    expect(csvCell('189,90')).toBe('189,90');
  });
});

describe('periodStartBr', () => {
  it('começa à meia-noite de Brasília, contando hoje como um dos dias', () => {
    // 17/12 às 10h em Brasília.
    const now = new Date('2026-12-17T13:00:00Z');
    expect(periodStartBr(1, now)).toBe('2026-12-17T03:00:00.000Z');
    expect(periodStartBr(7, now)).toBe('2026-12-11T03:00:00.000Z');
    expect(periodStartBr(30, now)).toBe('2026-11-18T03:00:00.000Z');
  });
  it('às 22h de Brasília (já é o dia seguinte em UTC) usa o dia de Brasília', () => {
    expect(periodStartBr(7, new Date('2026-12-18T01:00:00Z'))).toBe('2026-12-11T03:00:00.000Z');
  });
});

describe('periodRangeBr', () => {
  it('este mês: do dia 1 à meia-noite de Brasília, sem fim', () => {
    expect(periodRangeBr('mes', new Date('2026-12-17T13:00:00Z'))).toEqual({
      inicio: '2026-12-01T03:00:00.000Z',
    });
  });
  it('na última noite do mês em Brasília (já dia 1º em UTC) ainda é o mês de Brasília', () => {
    expect(periodRangeBr('mes', new Date('2026-12-01T01:00:00Z'))).toEqual({
      inicio: '2026-11-01T03:00:00.000Z',
    });
  });
  it('mês passado: do dia 1 do mês anterior até o dia 1 deste, virando o ano', () => {
    expect(periodRangeBr('mesPassado', new Date('2026-12-17T13:00:00Z'))).toEqual({
      inicio: '2026-11-01T03:00:00.000Z',
      fim: '2026-12-01T03:00:00.000Z',
    });
    expect(periodRangeBr('mesPassado', new Date('2027-01-01T12:00:00Z'))).toEqual({
      inicio: '2026-12-01T03:00:00.000Z',
      fim: '2027-01-01T03:00:00.000Z',
    });
    expect(periodRangeBr('mesPassado', new Date('2026-03-10T12:00:00Z'))).toEqual({
      inicio: '2026-02-01T03:00:00.000Z',
      fim: '2026-03-01T03:00:00.000Z',
    });
  });
  it('últimos N dias continuam iguais', () => {
    const now = new Date('2026-12-17T13:00:00Z');
    expect(periodRangeBr('7d', now)).toEqual({ inicio: periodStartBr(7, now) });
    expect(periodRangeBr('90d', now)).toEqual({ inicio: periodStartBr(90, now) });
  });
  it('nome do mês no fuso de Brasília', () => {
    expect(monthNameBr('2026-11-01T03:00:00.000Z')).toBe('novembro');
  });
});

describe('salesTodayAndMonth', () => {
  const paidAt = (iso: string, totalCents: number) => ({
    items: [item('a', totalCents)],
    totalCents,
    payment: { paidAt: { toMillis: () => Date.parse(iso) } },
  });
  // Pedidos que a consulta do mês de novembro trouxe, um pago na última
  // noite do mês (horário de Brasília, já 1º/12 em UTC).
  const paid = [
    paidAt('2026-11-30T20:00:00-03:00', 10000),
    paidAt('2026-11-30T23:30:00-03:00', 5000),
    paidAt('2026-12-01T00:10:00-03:00', 3000),
  ];

  it('corta hoje e o mês na meia-noite de Brasília', () => {
    const r = salesTodayAndMonth(paid.slice(0, 2), new Date('2026-11-30T23:59:00-03:00'));
    expect(r.hoje).toMatchObject({ orders: 2, revenue: 15000 });
    expect(r.mes).toMatchObject({ orders: 2, revenue: 15000 });
  });

  it('depois da virada do mês, o mês passado sai de hoje e do mês', () => {
    const r = salesTodayAndMonth(paid, new Date('2026-12-01T12:00:00-03:00'));
    expect(r.hoje).toMatchObject({ orders: 1, revenue: 3000 });
    expect(r.mes).toMatchObject({ orders: 1, revenue: 3000 });
  });

  it('virada do dia no meio do mês: ontem sai de hoje e fica no mês', () => {
    const r = salesTodayAndMonth(
      [paidAt('2026-12-14T23:50:00-03:00', 4000), paidAt('2026-12-15T00:05:00-03:00', 2000)],
      new Date('2026-12-15T09:00:00-03:00'),
    );
    expect(r.hoje.revenue).toBe(2000);
    expect(r.mes.revenue).toBe(6000);
  });
});
