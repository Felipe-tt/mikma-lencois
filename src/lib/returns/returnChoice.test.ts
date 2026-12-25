import { describe, expect, it } from 'vitest';

import { initialChoice, variantOnProductChange, effectiveVariant } from './returnChoice';

describe('escolhaInicial', () => {
  it('mesmo produto, sem variação: o cliente escolhe', () => {
    expect(initialChoice([{ sku: 'p1_casal', productId: 'p1' }])).toEqual({
      p1_casal: { productId: 'p1', variantId: '' },
    });
  });
});

describe('variacaoAoTrocarProduto', () => {
  it('uma variação só já vem escolhida; várias, nenhuma', () => {
    expect(variantOnProductChange([{ id: 'unica' }])).toBe('unica');
    expect(variantOnProductChange([{ id: 'a' }, { id: 'b' }])).toBe('');
    expect(variantOnProductChange(undefined)).toBe('');
  });
});

describe('variacaoEfetiva', () => {
  const variants = [{ id: 'casal' }, { id: 'queen' }];
  it('usa a escolhida quando existe no produto', () => {
    expect(effectiveVariant({ productId: 'p1', variantId: 'queen' }, variants)).toBe('queen');
  });
  it('sem escolha ou escolha que não existe: vazio, ou a única', () => {
    expect(effectiveVariant({ productId: 'p1', variantId: '' }, variants)).toBe('');
    expect(effectiveVariant({ productId: 'p1', variantId: 'king' }, variants)).toBe('');
    expect(effectiveVariant({ productId: 'p1', variantId: '' }, [{ id: 'unica' }])).toBe('unica');
  });
});
