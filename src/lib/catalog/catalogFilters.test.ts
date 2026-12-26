import { describe, expect, it } from 'vitest';

import { colorGroups, filterCatalog, parsePriceRange, priceRanges } from './catalogFilters';

const v = (size: string, color: string, colorName?: string) => ({ id: `${size}-${color}`, size, color, colorName });
const product = (price: number, variants: Array<ReturnType<typeof v>> = []) =>
  ({ price, variants }) as unknown as { price: number; variants: never[] };

describe('priceRanges', () => {
  it('três faixas redondas a partir dos preços do catálogo', () => {
    const ranges = priceRanges([18990, 25990, 39990, 3990].map(price => ({ price })));
    expect(ranges.map(r => r.label)).toEqual(['Até R$ 100', 'R$ 100 a 300', 'Acima de R$ 300']);
    expect(ranges.map(r => r.key)).toEqual(['ate-100', '100-300', 'acima-300']);
  });
  it('cada faixa fica com uns terços do catálogo', () => {
    const prices = [9990, 11990, 12990, 14990, 17990, 19990, 22990, 24990, 29990, 34990];
    const ranges = priceRanges(prices.map(price => ({ price })));
    const counts = ranges.map(
      r =>
        filterCatalog(
          prices.map(p => product(p)),
          { price: r },
        ).length,
    );
    expect(counts.reduce((a, b) => a + b)).toBe(prices.length);
    expect(Math.max(...counts)).toBeLessThanOrEqual(5);
  });
  it('preço que cai no limite fica na faixa de baixo', () => {
    const [ate] = priceRanges([10000, 20000, 30000].map(price => ({ price })));
    expect(ate.label).toBe('Até R$ 100');
    expect(filterCatalog([product(10000), product(10001)], { price: ate })).toHaveLength(1);
  });
  it('um preço só não tem filtro; dois preços dão duas faixas', () => {
    expect(priceRanges([{ price: 9990 }, { price: 9990 }])).toEqual([]);
    expect(priceRanges([{ price: 9990 }, { price: 19990 }]).map(r => r.label)).toEqual([
      'Até R$ 100',
      'Acima de R$ 100',
    ]);
  });
});

describe('parsePriceRange', () => {
  it('lê as três formas da URL', () => {
    expect(parsePriceRange('ate-150')).toMatchObject({ max: 15000, label: 'Até R$ 150' });
    expect(parsePriceRange('150-250')).toMatchObject({ min: 15000, max: 25000, label: 'R$ 150 a 250' });
    expect(parsePriceRange('acima-1000')).toMatchObject({ min: 100000, label: 'Acima de R$ 1.000' });
  });
  it('ignora valor estranho', () => {
    for (const bad of [undefined, '', 'barato', '250-150', 'ate--1', 'ate-1e9']) {
      expect(parsePriceRange(bad)).toBeNull();
    }
  });
});

describe('colorGroups', () => {
  it('mesmo nome é uma cor só, e cores quase iguais se juntam com o nome mais comum', () => {
    const groups = colorGroups([
      product(1, [v('casal', '#FFFFFF', 'Branco')]),
      product(1, [v('queen', '#FDFDFD', 'branco')]),
      product(1, [v('king', '#FEFEFE', 'Branco Neve')]),
      product(1, [v('casal', '#1F2A44', 'Azul Marinho'), v('king', '#D9C7A8', 'Areia')]),
    ]);
    expect(groups.map(g => [g.key, g.name])).toEqual([
      ['branco', 'Branco'],
      ['areia', 'Areia'],
      ['azul-marinho', 'Azul Marinho'],
    ]);
    expect(groups[0].members.size).toBe(3);
    expect(groups.map(g => g.light)).toEqual([true, true, false]);
  });
  it('sem nome usa o nome da paleta; hex inválido fica de fora', () => {
    const groups = colorGroups([product(1, [v('casal', '#000000'), v('casal', 'azul')])]);
    expect(groups).toHaveLength(1);
    expect(groups[0].name).not.toBe('');
  });
});

describe('filterCatalog', () => {
  const catalog = [
    product(18990, [v('casal', '#F5F1EA', 'Branco'), v('king', '#B8B8B4', 'Cinza')]),
    product(25990, [v('queen', '#F5F1EA', 'Branco')]),
    product(3990, [v('unico', '#9DB0C2', 'Azul')]),
  ];
  const groups = colorGroups(catalog);
  const branco = groups.find(g => g.key === 'branco')!;

  it('cor e tamanho valem para a mesma variação', () => {
    expect(filterCatalog(catalog, { color: branco })).toHaveLength(2);
    expect(filterCatalog(catalog, { color: branco, size: 'king' })).toHaveLength(0);
    expect(filterCatalog(catalog, { color: branco, size: 'casal' })).toEqual([catalog[0]]);
  });
  it('preço junta com os outros filtros', () => {
    const ate200 = parsePriceRange('ate-200')!;
    expect(filterCatalog(catalog, { price: ate200 })).toEqual([catalog[0], catalog[2]]);
    expect(filterCatalog(catalog, { price: ate200, color: branco })).toEqual([catalog[0]]);
  });
  it('sem filtro devolve tudo', () => {
    expect(filterCatalog(catalog, {})).toEqual(catalog);
  });
});
