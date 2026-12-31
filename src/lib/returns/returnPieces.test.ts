import { describe, expect, it } from 'vitest';

import { groupBySku, takePieces } from './returnPieces';

const items = [
  { sku: 'jogo', quantity: 2, swapSku: 'fronha_azul' },
  { sku: 'lencol', quantity: 1 },
  { sku: 'jogo', quantity: 1, swapSku: 'fronha_rosa' },
];

describe('peças do pedido na troca', () => {
  it('o mesmo SKU em duas linhas vira uma, com a soma', () => {
    expect(groupBySku(items).map(i => [i.sku, i.quantity])).toEqual([
      ['jogo', 3],
      ['lencol', 1],
    ]);
    expect(items[0].quantity).toBe(2);
  });

  it('devolver as três: cada linha leva a sua fronha', () => {
    expect(takePieces(items, 'jogo', 3, 0)).toEqual([items[0], items[2]]);
  });

  it('pula as que já voltaram e nunca passa do comprado', () => {
    expect(takePieces(items, 'jogo', 9, 1)).toEqual([{ ...items[0], quantity: 1 }, items[2]]);
    expect(takePieces(items, 'jogo', 1, 3)).toEqual([]);
  });
});
