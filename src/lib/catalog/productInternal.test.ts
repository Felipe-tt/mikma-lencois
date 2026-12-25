import { describe, it, expect } from 'vitest';

import { isPermissionDenied } from '@/lib/cart/cartPrices';

import { productInternalPath, savedStorePrice, withStorePrice } from './productInternal';

describe('preço da loja física no interno', () => {
  it('caminho fica embaixo do produto (backup e restauração levam junto)', () => {
    expect(productInternalPath('p1')).toBe('products/p1/interno/loja');
  });

  it('interno vale mais; sem ele, o campo antigo do produto', () => {
    expect(savedStorePrice({ storePrice: 1000 }, { storePrice: 2000 })).toBe(2000);
    expect(savedStorePrice({ storePrice: 1000 }, null)).toBe(1000);
    expect(savedStorePrice({ storePrice: 1000 }, { storePrice: 0 })).toBe(1000);
    expect(savedStorePrice({}, undefined)).toBeUndefined();
    expect(savedStorePrice({ storePrice: 'x' }, {})).toBeUndefined();
  });

  it('withStorePrice põe o preço do interno no produto, sem inventar quando não há', () => {
    expect(withStorePrice({ id: 'a', price: 1100, storePrice: 1000 }, { storePrice: 2000 })).toEqual({
      id: 'a',
      price: 1100,
      storePrice: 2000,
    });
    const semPreco: { id: string; price: number; storePrice?: number } = { id: 'a', price: 1100 };
    expect(withStorePrice(semPreco, null)).toEqual({ id: 'a', price: 1100 });
    expect(withStorePrice({ id: 'a', price: 1100, storePrice: 0 }, null)).toEqual({ id: 'a', price: 1100 });
  });
});

describe('recusa das regras ao ler produto', () => {
  it('só permission-denied conta como indisponível', () => {
    expect(isPermissionDenied({ code: 'permission-denied' })).toBe(true);
    expect(isPermissionDenied({ code: 'unavailable' })).toBe(false);
    expect(isPermissionDenied(new Error('x'))).toBe(false);
    expect(isPermissionDenied(null)).toBe(false);
  });
});
