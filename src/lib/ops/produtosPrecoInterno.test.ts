import { describe, it, expect } from 'vitest';

import { savedStorePrice } from '@/lib/productInternal';

import { migrarProduto, semMudanca } from '../../../scripts/lib/produtos-preco-interno.mjs';

describe('migração do preço da loja para o interno', () => {
  it('leva o storePrice do produto para o interno e apaga do produto', () => {
    expect(migrarProduto({ price: 1100, storePrice: 1000 }, null)).toEqual({
      interno: { storePrice: 1000 },
      apagar: true,
      aviso: null,
    });
  });

  it('interno já tem preço: vale o do interno, só apaga do produto', () => {
    const m = migrarProduto({ price: 1100, storePrice: 1000 }, { storePrice: 2000 });
    expect(m).toEqual({ interno: {}, apagar: true, aviso: null });
    // O código novo já lia o mesmo preço antes da migração.
    expect(savedStorePrice({ storePrice: 1000 }, { storePrice: 2000 })).toBe(2000);
  });

  it('produto sem storePrice (novo ou já migrado): nada a mudar', () => {
    expect(semMudanca(migrarProduto({ price: 1100 }, { storePrice: 1000 }))).toBe(true);
    expect(semMudanca(migrarProduto({ price: 1100 }, null))).toBe(true);
  });

  it('storePrice que não é preço: apaga com aviso, sem gravar no interno', () => {
    for (const v of [0, -5, 'abc', null]) {
      const m = migrarProduto({ price: 1100, storePrice: v }, null);
      expect(m.interno).toEqual({});
      expect(m.apagar).toBe(true);
      expect(m.aviso).toMatch(/inválido/);
    }
  });

  it('dá o mesmo preço que o código novo lia antes da migração', () => {
    const casos: Array<[Record<string, unknown>, Record<string, unknown> | null]> = [
      [{ storePrice: 1000 }, null],
      [{ storePrice: 1000 }, { storePrice: 2000 }],
      [{}, { storePrice: 3000 }],
    ];
    for (const [p, i] of casos) {
      const m = migrarProduto(p, i);
      const depois = { ...(i ?? {}), ...m.interno };
      expect(savedStorePrice({}, depois)).toBe(savedStorePrice(p, i));
    }
  });
});
