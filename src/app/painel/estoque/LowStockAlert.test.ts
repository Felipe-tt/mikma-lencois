import { describe, expect, it } from 'vitest';

import { lowStockHeadline } from './LowStockAlert';

describe('aviso de estoque baixo', () => {
  it('separa o que acabou do que está acabando', () => {
    expect(lowStockHeadline(1, 0)).toBe('1 item está quase acabando');
    expect(lowStockHeadline(3, 0)).toBe('3 itens estão quase acabando');
    expect(lowStockHeadline(1, 1)).toBe('1 item acabou');
    expect(lowStockHeadline(2, 2)).toBe('2 itens acabaram');
    expect(lowStockHeadline(3, 1)).toBe('1 item acabou e 2 estão quase acabando');
    expect(lowStockHeadline(2, 1)).toBe('1 item acabou e 1 está quase acabando');
  });
});
