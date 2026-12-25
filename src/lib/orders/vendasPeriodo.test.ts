import { describe, expect, it } from 'vitest';

import { salesSummary } from './relatorio';
import {
  cumulativeSum,
  shiftPeriod,
  daysBetween,
  periodSlices,
  paymentMethods,
  periodRange,
  bestSlice,
  samePeriodLastYear,
  findTopPiece,
  ordersInPeriod,
  currentPeriod,
  latestSale,
  salesBySlice,
} from './vendasPeriodo';

const paidAt = (
  iso: string,
  totalCents: number,
  extra: Record<string, unknown> = {},
  productId = 'a',
  quantity = 1,
) => ({
  items: [
    {
      productId,
      productName: `Lençol ${productId}`,
      unitPrice: Math.round(totalCents / quantity),
      quantity,
      image: `/${productId}.jpg`,
    },
  ],
  totalCents,
  ...extra,
  payment: { paidAt: { toMillis: () => Date.parse(iso) }, ...(extra.payment as object) },
});

describe('períodos', () => {
  it('mês e ano de hoje em Brasília, mesmo já sendo outro dia em UTC', () => {
    const now = new Date('2027-01-01T01:30:00Z'); // 31/12, 22h30 em Brasília
    expect(currentPeriod(now)).toBe('2026-12');
    expect(currentPeriod(now, true)).toBe('2026');
  });

  it('anda mês a mês virando o ano, e ano a ano', () => {
    expect(shiftPeriod('2026-12', 1)).toBe('2027-01');
    expect(shiftPeriod('2026-01', -1)).toBe('2025-12');
    expect(shiftPeriod('2026-03', -14)).toBe('2025-01');
    expect(shiftPeriod('2026', -1)).toBe('2025');
    expect(samePeriodLastYear('2026-02')).toBe('2025-02');
    expect(samePeriodLastYear('2026')).toBe('2025');
  });

  it('janela do dia 1º à meia-noite de Brasília até o início do seguinte', () => {
    expect(periodRange('2026-12')).toEqual({
      inicio: '2026-12-01T03:00:00.000Z',
      fim: '2027-01-01T03:00:00.000Z',
    });
    expect(periodRange('2026')).toEqual({ inicio: '2026-01-01T03:00:00.000Z', fim: '2027-01-01T03:00:00.000Z' });
  });

  it('dias de cada mês (fevereiro bissexto) e meses do ano', () => {
    expect(periodSlices('2028-02')).toHaveLength(29);
    expect(periodSlices('2026-02')).toHaveLength(28);
    expect(periodSlices('2026-12').at(-1)).toBe('2026-12-31');
    expect(periodSlices('2026')).toEqual(
      Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`),
    );
  });
});

describe('vendasPorFatia', () => {
  const orders = [
    paidAt('2026-12-01T00:10:00-03:00', 10000),
    // 31/12 às 23h em Brasília (já 2027 em UTC): ainda é dezembro.
    paidAt('2026-12-31T23:00:00-03:00', 5000, { payment: { method: 'card' } }),
    paidAt('2026-12-31T10:00:00-03:00', 3000, { payment: { partialRefundCents: 1000 } }),
    paidAt('2026-12-15T10:00:00-03:00', 8000, { payment: { abacateSandbox: true } }),
    paidAt('2026-12-15T11:00:00-03:00', 4000, { payment: { refundStatus: 'done' } }),
    paidAt('2026-12-20T11:00:00-03:00', 2000, { troca: { origemOrderId: 'x' } }, 'b'),
    paidAt('2026-11-30T23:59:00-03:00', 7000),
  ];

  it('separa por dia de Brasília e soma igual ao resumo do mês', () => {
    const ofMonth = ordersInPeriod(orders, '2026-12');
    expect(ofMonth).toHaveLength(6);
    const slices = salesBySlice(ofMonth, '2026-12');
    expect(slices).toHaveLength(31);
    expect(slices[0]).toEqual({ chave: '2026-12-01', revenue: 10000, orders: 1 });
    expect(slices[14]).toEqual({ chave: '2026-12-15', revenue: 0, orders: 0 });
    // Troca soma a diferença paga, sem virar pedido.
    expect(slices[19]).toEqual({ chave: '2026-12-20', revenue: 2000, orders: 0 });
    expect(slices[30]).toEqual({ chave: '2026-12-31', revenue: 7000, orders: 2 });
    const r = salesSummary(ofMonth);
    expect(slices.reduce((s, f) => s + f.revenue, 0)).toBe(r.revenue);
    expect(slices.reduce((s, f) => s + f.orders, 0)).toBe(r.orders);
    expect(cumulativeSum(slices).at(-1)).toBe(r.revenue);
  });

  it('no ano, uma fatia por mês', () => {
    const slices = salesBySlice(orders, '2026');
    expect(slices.map(f => f.revenue).slice(10)).toEqual([7000, 19000]);
    expect(bestSlice(slices)?.chave).toBe('2026-12');
  });

  it('melhor dia: o que mais vendeu, o primeiro no empate, nenhum sem venda', () => {
    expect(
      bestSlice([
        { chave: 'a', revenue: 5, orders: 1 },
        { chave: 'b', revenue: 9, orders: 1 },
        { chave: 'c', revenue: 9, orders: 2 },
      ])?.chave,
    ).toBe('b');
    expect(bestSlice(salesBySlice([], '2026-12'))).toBeNull();
  });
});

describe('destaques', () => {
  it('peça mais vendida em unidades, sem troca nem pedido devolvido', () => {
    const p = findTopPiece([
      paidAt('2026-12-02T10:00:00-03:00', 30000, {}, 'caro'),
      paidAt('2026-12-03T10:00:00-03:00', 8000, {}, 'fronha', 2),
      paidAt('2026-12-04T10:00:00-03:00', 4000, {}, 'fronha'),
      paidAt('2026-12-05T10:00:00-03:00', 9000, { troca: {} }, 'caro', 3),
      paidAt('2026-12-06T10:00:00-03:00', 9000, { payment: { refundStatus: 'done' } }, 'caro', 3),
    ]);
    expect(p).toEqual({ productId: 'fronha', name: 'Lençol fronha', image: '/fronha.jpg', qty: 3, revenue: 12000 });
    expect(findTopPiece([])).toBeNull();
  });

  it('PIX e cartão contam só vendas', () => {
    expect(
      paymentMethods([
        paidAt('2026-12-02T10:00:00-03:00', 100, { payment: { method: 'pix' } }),
        paidAt('2026-12-02T11:00:00-03:00', 100, { payment: { method: 'card' } }),
        paidAt('2026-12-02T12:00:00-03:00', 100),
        paidAt('2026-12-02T13:00:00-03:00', 100, { payment: { method: 'card', abacateSandbox: true } }),
      ]),
    ).toEqual({ pix: 2, cartao: 1 });
  });

  it('última venda ignora teste e devolução total', () => {
    const valid = paidAt('2026-12-10T10:00:00-03:00', 100);
    expect(
      latestSale([
        paidAt('2026-12-01T10:00:00-03:00', 100),
        valid,
        paidAt('2026-12-12T10:00:00-03:00', 100, { payment: { abacateSandbox: true } }),
        paidAt('2026-12-13T10:00:00-03:00', 100, { payment: { refundStatus: 'done' } }),
      ]),
    ).toBe(valid);
    expect(latestSale([])).toBeNull();
  });

  it('dias corridos pelo calendário de Brasília', () => {
    expect(daysBetween(new Date('2026-12-24T23:50:00-03:00'), new Date('2026-12-25T00:10:00-03:00'))).toBe(1);
    expect(daysBetween(new Date('2026-11-25T12:00:00-03:00'), new Date('2026-12-25T08:00:00-03:00'))).toBe(30);
  });
});
