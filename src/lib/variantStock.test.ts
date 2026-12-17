import { describe, expect, it } from 'vitest';
import { restockVariants, variantStock } from './variantStock';

const inv = (variantId: string, quantity: number, reserved = 0) => ({ sku: `p1_${variantId}`, quantity, reserved });
const variants = [{ id: 'casal' }, { id: 'queen' }, { id: 'king' }];

describe('variantStock', () => {
  it('desconta o reservado e ignora meio par', () => {
    expect(variantStock('p1', 'casal', [inv('casal', 5, 2)])).toBe(3);
    expect(variantStock('p1', 'casal', [inv('casal', 1.5, 0)])).toBe(1);
    expect(variantStock('p1', 'casal', [inv('casal', 0.5, 0)])).toBe(0);
  });

  it('sem linha de estoque ou reservado acima do estoque dá 0', () => {
    expect(variantStock('p1', 'casal', [])).toBe(0);
    expect(variantStock('p1', 'casal', [inv('casal', 1, 3)])).toBe(0);
  });

  it('não confunde a variação de outro produto', () => {
    expect(variantStock('p2', 'casal', [inv('casal', 4)])).toBe(0);
  });
});

describe('restockVariants', () => {
  it('lista as esgotadas quando a escolhida está esgotada', () => {
    const stock = [inv('casal', 0), inv('queen', 3)];
    expect(restockVariants('p1', variants, stock, 'casal').map(v => v.id)).toEqual(['casal', 'king']);
  });

  it('escolhida com estoque (limite da fronha trocada): nada a avisar', () => {
    const stock = [inv('casal', 2), inv('queen', 0)];
    expect(restockVariants('p1', variants, stock, 'casal')).toEqual([]);
  });

  it('sem variação escolhida: nada a avisar', () => {
    expect(restockVariants('p1', variants, [], null)).toEqual([]);
  });
});
