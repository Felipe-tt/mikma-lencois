import { describe, expect, it } from 'vitest';

import { resumoVendas } from './relatorio';
import {
  acumulado,
  deslocarPeriodo,
  diasEntre,
  fatiasDoPeriodo,
  formasDePagamento,
  intervaloDoPeriodo,
  melhorFatia,
  mesmoPeriodoAnoPassado,
  pecaMaisVendida,
  pedidosDoPeriodo,
  periodoAtual,
  ultimaVenda,
  vendasPorFatia,
} from './vendasPeriodo';

const pago = (iso: string, totalCents: number, extra: Record<string, unknown> = {}, productId = 'a', quantity = 1) => ({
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
    const agora = new Date('2027-01-01T01:30:00Z'); // 31/12, 22h30 em Brasília
    expect(periodoAtual(agora)).toBe('2026-12');
    expect(periodoAtual(agora, true)).toBe('2026');
  });

  it('anda mês a mês virando o ano, e ano a ano', () => {
    expect(deslocarPeriodo('2026-12', 1)).toBe('2027-01');
    expect(deslocarPeriodo('2026-01', -1)).toBe('2025-12');
    expect(deslocarPeriodo('2026-03', -14)).toBe('2025-01');
    expect(deslocarPeriodo('2026', -1)).toBe('2025');
    expect(mesmoPeriodoAnoPassado('2026-02')).toBe('2025-02');
    expect(mesmoPeriodoAnoPassado('2026')).toBe('2025');
  });

  it('janela do dia 1º à meia-noite de Brasília até o início do seguinte', () => {
    expect(intervaloDoPeriodo('2026-12')).toEqual({
      inicio: '2026-12-01T03:00:00.000Z',
      fim: '2027-01-01T03:00:00.000Z',
    });
    expect(intervaloDoPeriodo('2026')).toEqual({ inicio: '2026-01-01T03:00:00.000Z', fim: '2027-01-01T03:00:00.000Z' });
  });

  it('dias de cada mês (fevereiro bissexto) e meses do ano', () => {
    expect(fatiasDoPeriodo('2028-02')).toHaveLength(29);
    expect(fatiasDoPeriodo('2026-02')).toHaveLength(28);
    expect(fatiasDoPeriodo('2026-12').at(-1)).toBe('2026-12-31');
    expect(fatiasDoPeriodo('2026')).toEqual(
      Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`),
    );
  });
});

describe('vendasPorFatia', () => {
  const pedidos = [
    pago('2026-12-01T00:10:00-03:00', 10000),
    // 31/12 às 23h em Brasília (já 2027 em UTC): ainda é dezembro.
    pago('2026-12-31T23:00:00-03:00', 5000, { payment: { method: 'card' } }),
    pago('2026-12-31T10:00:00-03:00', 3000, { payment: { partialRefundCents: 1000 } }),
    pago('2026-12-15T10:00:00-03:00', 8000, { payment: { abacateSandbox: true } }),
    pago('2026-12-15T11:00:00-03:00', 4000, { payment: { refundStatus: 'done' } }),
    pago('2026-12-20T11:00:00-03:00', 2000, { troca: { origemOrderId: 'x' } }, 'b'),
    pago('2026-11-30T23:59:00-03:00', 7000),
  ];

  it('separa por dia de Brasília e soma igual ao resumo do mês', () => {
    const doMes = pedidosDoPeriodo(pedidos, '2026-12');
    expect(doMes).toHaveLength(6);
    const fatias = vendasPorFatia(doMes, '2026-12');
    expect(fatias).toHaveLength(31);
    expect(fatias[0]).toEqual({ chave: '2026-12-01', revenue: 10000, orders: 1 });
    expect(fatias[14]).toEqual({ chave: '2026-12-15', revenue: 0, orders: 0 });
    // Troca soma a diferença paga, sem virar pedido.
    expect(fatias[19]).toEqual({ chave: '2026-12-20', revenue: 2000, orders: 0 });
    expect(fatias[30]).toEqual({ chave: '2026-12-31', revenue: 7000, orders: 2 });
    const r = resumoVendas(doMes);
    expect(fatias.reduce((s, f) => s + f.revenue, 0)).toBe(r.revenue);
    expect(fatias.reduce((s, f) => s + f.orders, 0)).toBe(r.orders);
    expect(acumulado(fatias).at(-1)).toBe(r.revenue);
  });

  it('no ano, uma fatia por mês', () => {
    const fatias = vendasPorFatia(pedidos, '2026');
    expect(fatias.map(f => f.revenue).slice(10)).toEqual([7000, 19000]);
    expect(melhorFatia(fatias)?.chave).toBe('2026-12');
  });

  it('melhor dia: o que mais vendeu, o primeiro no empate, nenhum sem venda', () => {
    expect(
      melhorFatia([
        { chave: 'a', revenue: 5, orders: 1 },
        { chave: 'b', revenue: 9, orders: 1 },
        { chave: 'c', revenue: 9, orders: 2 },
      ])?.chave,
    ).toBe('b');
    expect(melhorFatia(vendasPorFatia([], '2026-12'))).toBeNull();
  });
});

describe('destaques', () => {
  it('peça mais vendida em unidades, sem troca nem pedido devolvido', () => {
    const p = pecaMaisVendida([
      pago('2026-12-02T10:00:00-03:00', 30000, {}, 'caro'),
      pago('2026-12-03T10:00:00-03:00', 8000, {}, 'fronha', 2),
      pago('2026-12-04T10:00:00-03:00', 4000, {}, 'fronha'),
      pago('2026-12-05T10:00:00-03:00', 9000, { troca: {} }, 'caro', 3),
      pago('2026-12-06T10:00:00-03:00', 9000, { payment: { refundStatus: 'done' } }, 'caro', 3),
    ]);
    expect(p).toEqual({ productId: 'fronha', name: 'Lençol fronha', image: '/fronha.jpg', qty: 3, revenue: 12000 });
    expect(pecaMaisVendida([])).toBeNull();
  });

  it('PIX e cartão contam só vendas', () => {
    expect(
      formasDePagamento([
        pago('2026-12-02T10:00:00-03:00', 100, { payment: { method: 'pix' } }),
        pago('2026-12-02T11:00:00-03:00', 100, { payment: { method: 'card' } }),
        pago('2026-12-02T12:00:00-03:00', 100),
        pago('2026-12-02T13:00:00-03:00', 100, { payment: { method: 'card', abacateSandbox: true } }),
      ]),
    ).toEqual({ pix: 2, cartao: 1 });
  });

  it('última venda ignora teste e devolução total', () => {
    const certa = pago('2026-12-10T10:00:00-03:00', 100);
    expect(
      ultimaVenda([
        pago('2026-12-01T10:00:00-03:00', 100),
        certa,
        pago('2026-12-12T10:00:00-03:00', 100, { payment: { abacateSandbox: true } }),
        pago('2026-12-13T10:00:00-03:00', 100, { payment: { refundStatus: 'done' } }),
      ]),
    ).toBe(certa);
    expect(ultimaVenda([])).toBeNull();
  });

  it('dias corridos pelo calendário de Brasília', () => {
    expect(diasEntre(new Date('2026-12-24T23:50:00-03:00'), new Date('2026-12-25T00:10:00-03:00'))).toBe(1);
    expect(diasEntre(new Date('2026-11-25T12:00:00-03:00'), new Date('2026-12-25T08:00:00-03:00'))).toBe(30);
  });
});
