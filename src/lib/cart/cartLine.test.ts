import { describe, expect, it } from 'vitest';

import type { CartItem } from '@/types';

import { lineAvailable } from './cartLine';

const item = (over: Partial<CartItem> = {}) => ({ sku: 'jogo_v1', quantity: 1, ...over }) as CartItem;

describe('lineAvailable', () => {
  it('sem dado de estoque ainda', () => {
    expect(lineAvailable(item(), {})).toBeUndefined();
  });

  it('usa o estoque do item, sem meio par', () => {
    expect(lineAvailable(item(), { jogo_v1: 3.5 })).toBe(3);
  });

  it('com fronha trocada, limita pelas fronhas que cada unidade leva', () => {
    const j = item({ swapSku: 'fronha_f1', swapQtyPerUnit: 2 });
    expect(lineAvailable(j, { jogo_v1: 10, fronha_f1: 5 })).toBe(2);
    expect(lineAvailable(j, { jogo_v1: 1, fronha_f1: 50 })).toBe(1);
    expect(lineAvailable(j, { fronha_f1: 4 })).toBe(2);
    expect(lineAvailable(j, { jogo_v1: 4 })).toBe(4);
  });
});

describe('lineAvailable com as outras linhas', () => {
  it('desconta o mesmo SKU levado por outra linha, como item ou como fronha trocada', () => {
    const standard = item({ quantity: 2 });
    const swapped = item({ quantity: 1, swapSku: 'fronha_f1', swapQtyPerUnit: 1, note: 'x' });
    const avulsa = item({ sku: 'fronha_f1', quantity: 2 });
    const all = [standard, swapped, avulsa];
    expect(lineAvailable(standard, { jogo_v1: 3, fronha_f1: 3 }, all)).toBe(2);
    expect(lineAvailable(swapped, { jogo_v1: 3, fronha_f1: 3 }, all)).toBe(1);
    expect(lineAvailable(avulsa, { jogo_v1: 3, fronha_f1: 3 }, all)).toBe(2);
    expect(lineAvailable(standard, { jogo_v1: 2 }, all)).toBe(1);
    expect(lineAvailable(swapped, { jogo_v1: 1, fronha_f1: 9 }, all)).toBe(0);
  });
});
