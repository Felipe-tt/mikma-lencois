import { describe, expect, it } from 'vitest';

import type { CartItem, Product } from '@/types';

import { pillowcaseMatches, pillowcasesOf, sheetsWithoutPillowcase } from './pillowcaseMatches';

const item = (productId: string, colorName = 'Areia', color = '#D9C7A8') =>
  ({ productId, sku: `${productId}_v1`, variant: { id: 'v1', color, colorName }, quantity: 1 }) as CartItem;
const pillow = (id: string, colorName: string, color: string, extra: Partial<Product> = {}) =>
  ({
    id,
    name: `Fronha ${colorName}`,
    category: 'Fronhas',
    variants: [{ id: 'v1', color, colorName }],
    ...extra,
  }) as Product;

const CATEGORY: Record<string, string> = { lencol: 'Lençóis', jogo: 'Jogos de cama', fronha: 'Fronhas' };
const need = (...ids: string[]) =>
  sheetsWithoutPillowcase(
    ids.map(id => item(id)),
    id => CATEGORY[id],
  ).length > 0;

describe('sheetsWithoutPillowcase', () => {
  it('só com lençol na sacola', () => {
    expect(need('lencol')).toBe(true);
    expect(need('lencol', 'fronha')).toBe(false);
    expect(need('lencol', 'jogo')).toBe(false);
    expect(need('fronha')).toBe(false);
    expect(need()).toBe(false);
  });

  it('produto ainda carregando: espera', () => {
    expect(need('lencol', 'desconhecido')).toBe(false);
  });
});

describe('pillowcaseMatches', () => {
  const catalog = [
    pillow('preta', 'Preto', '#111111'),
    pillow('bege', 'Bege', '#DCCBB0'),
    pillow('areia', 'Areia', '#000000'),
    pillow('branca', 'Branco', '#F5F1EA'),
    pillow('azul', 'Azul', '#9DB0C2'),
  ];
  const all = Object.fromEntries(catalog.map(p => [`${p.id}_v1`, 5]));

  it('mesma cor primeiro, depois a mais parecida, até três', () => {
    expect(pillowcaseMatches([item('lencol')], catalog, all).map(p => p.id)).toEqual(['areia', 'bege', 'branca']);
  });

  it('esgotada ou sem estoque informado não aparece', () => {
    expect(pillowcaseMatches([item('lencol')], catalog, { preta_v1: 2, areia_v1: 0 }).map(p => p.id)).toEqual([
      'preta',
    ]);
  });

  it('fica de fora a que tem mais de uma variação para escolher', () => {
    const two = pillow('duas', 'Areia', '#D9C7A8', {
      variants: [
        { id: 'v1', color: '#D9C7A8' },
        { id: 'v2', color: '#FFFFFF' },
      ] as Product['variants'],
    });
    expect(pillowcasesOf([two, catalog[0]]).map(p => p.id)).toEqual(['preta']);
  });
});
