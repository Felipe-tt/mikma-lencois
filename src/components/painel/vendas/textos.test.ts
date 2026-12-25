import { describe, expect, it } from 'vitest';

import type { Slice } from '@/lib/orders/vendasPeriodo';

import { dayInWords, comparisonPhrase, howLongAgo, periodName, ordersAndValue, periodTitle } from './textos';

// Ignora o separador de milhar/espaço do Intl: só os números importam aqui.
const clean = (s: string | null) => s?.replace(/\s/g, ' ') ?? null;

/** Novembro com vendas nos dias 10 (R$ 300) e 28 (R$ 500). */
const november: Slice[] = Array.from({ length: 30 }, (_, i) => ({
  chave: `2026-11-${String(i + 1).padStart(2, '0')}`,
  revenue: i === 9 ? 30000 : i === 27 ? 50000 : 0,
  orders: i === 9 || i === 27 ? 1 : 0,
}));
const base = { periodo: '2026-12', ehAtual: true, hoje: '2026-12-25', anterior: november, anoPassado: null };

describe('fraseDeComparacao', () => {
  it('mês de hoje que já passou o anterior inteiro', () => {
    expect(clean(comparisonPhrase({ ...base, total: 90000 }))).toBe(
      'Já passou novembro inteiro, que fechou em R$ 800,00.',
    );
  });

  it('mês de hoje abaixo: até onde o anterior tinha chegado nesta altura', () => {
    expect(clean(comparisonPhrase({ ...base, total: 10000 }))).toBe(
      'Em novembro, até o dia 25, tinham sido R$ 300,00. Novembro inteiro fechou em R$ 800,00.',
    );
  });

  it('sem venda ainda no anterior nesta altura: só o total dele', () => {
    expect(clean(comparisonPhrase({ ...base, hoje: '2026-12-05', total: 0 }))).toBe(
      'Novembro inteiro fechou em R$ 800,00.',
    );
  });

  it('mês passado: diferença em reais', () => {
    const past = { ...base, ehAtual: false };
    expect(clean(comparisonPhrase({ ...past, total: 100000 }))).toBe('R$ 200,00 a mais que novembro.');
    expect(clean(comparisonPhrase({ ...past, total: 50000 }))).toBe('R$ 300,00 a menos que novembro.');
    expect(comparisonPhrase({ ...past, total: 80000 })).toBe('O mesmo que novembro.');
  });

  it('anterior sem venda: mesmo mês do ano passado, se houver', () => {
    const empty = november.map(f => ({ ...f, revenue: 0, orders: 0 }));
    expect(
      clean(comparisonPhrase({ ...base, anterior: empty, total: 0, anoPassado: { revenue: 90000, orders: 5 } })),
    ).toBe('Em dezembro de 2025 foram R$ 900,00 em 5 pedidos.');
    expect(comparisonPhrase({ ...base, anterior: empty, total: 0, anoPassado: { revenue: 0, orders: 0 } })).toBeNull();
  });

  it('ano de hoje compara com o ano anterior até o mesmo mês', () => {
    const lastYear: Slice[] = Array.from({ length: 12 }, (_, i) => ({
      chave: `2025-${String(i + 1).padStart(2, '0')}`,
      revenue: 10000,
      orders: 1,
    }));
    expect(
      clean(comparisonPhrase({ ...base, periodo: '2026', hoje: '2026-03-10', anterior: lastYear, total: 5000 })),
    ).toBe('Em 2025, até março, tinham sido R$ 300,00. 2025 inteiro fechou em R$ 1.200,00.');
  });
});

describe('textos curtos', () => {
  it('nomes de período e dia', () => {
    expect(periodName('2026-03')).toBe('março de 2026');
    expect(periodName('2026-03', false)).toBe('março');
    expect(periodName('2026')).toBe('2026');
    expect(periodTitle('2026-12', true)).toBe('Dezembro até agora');
    expect(periodTitle('2026-11', false)).toBe('Em novembro de 2026');
    expect(periodTitle('2026', true)).toBe('2026 até agora');
    expect(dayInWords('2026-12-25')).toBe('sexta-feira, 25 de dezembro');
    expect(dayInWords('2026-12-05', false)).toBe('5 de dezembro');
  });

  it('pedidos e tempo', () => {
    expect(clean(ordersAndValue(2, 38000))).toBe('2 pedidos, R$ 380,00');
    expect(ordersAndValue(0, 0)).toBe('nenhuma venda');
    expect(howLongAgo(0)).toBe('hoje');
    expect(howLongAgo(1)).toBe('ontem');
    expect(howLongAgo(12)).toBe('há 12 dias');
  });
});
