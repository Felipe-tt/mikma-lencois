import { describe, expect, it } from 'vitest';

import { escolhaInicial, variacaoAoTrocarProduto, variacaoEfetiva } from './trocaEscolha';

describe('escolhaInicial', () => {
  it('mesmo produto, sem variação: o cliente escolhe', () => {
    expect(escolhaInicial([{ sku: 'p1_casal', productId: 'p1' }])).toEqual({
      p1_casal: { productId: 'p1', variantId: '' },
    });
  });
});

describe('variacaoAoTrocarProduto', () => {
  it('uma variação só já vem escolhida; várias, nenhuma', () => {
    expect(variacaoAoTrocarProduto([{ id: 'unica' }])).toBe('unica');
    expect(variacaoAoTrocarProduto([{ id: 'a' }, { id: 'b' }])).toBe('');
    expect(variacaoAoTrocarProduto(undefined)).toBe('');
  });
});

describe('variacaoEfetiva', () => {
  const variants = [{ id: 'casal' }, { id: 'queen' }];
  it('usa a escolhida quando existe no produto', () => {
    expect(variacaoEfetiva({ productId: 'p1', variantId: 'queen' }, variants)).toBe('queen');
  });
  it('sem escolha ou escolha que não existe: vazio, ou a única', () => {
    expect(variacaoEfetiva({ productId: 'p1', variantId: '' }, variants)).toBe('');
    expect(variacaoEfetiva({ productId: 'p1', variantId: 'king' }, variants)).toBe('');
    expect(variacaoEfetiva({ productId: 'p1', variantId: '' }, [{ id: 'unica' }])).toBe('unica');
  });
});
