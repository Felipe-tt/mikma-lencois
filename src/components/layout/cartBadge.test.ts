import { describe, expect, it } from 'vitest';

import { cartBadgeText, cartLabel } from './cartBadge';

describe('selo do carrinho', () => {
  it('rótulo sem itens, com 1 e com poucos', () => {
    expect(cartLabel(0)).toBe('Carrinho');
    expect(cartLabel(1)).toBe('Carrinho, 1 item');
    expect(cartLabel(9)).toBe('Carrinho, 9 itens');
    expect(cartBadgeText(9)).toBe('9');
  });

  it('acima de 9 o rótulo contém o texto visível do selo', () => {
    for (const n of [10, 12, 99]) {
      expect(cartBadgeText(n)).toBe('9+');
      expect(cartLabel(n)).toContain(cartBadgeText(n));
      expect(cartLabel(n)).toContain(`${n} no total`);
    }
  });
});
