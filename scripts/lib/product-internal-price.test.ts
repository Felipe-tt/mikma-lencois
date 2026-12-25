import { describe, it, expect } from 'vitest';

import { savedStorePrice } from '@/lib/catalog/productInternal';

import { migrateProduct, isUnchanged } from './product-internal-price.mjs';

describe('migração do preço da loja para o interno', () => {
  it('leva o storePrice do produto para o interno e apaga do produto', () => {
    expect(migrateProduct({ price: 1100, storePrice: 1000 }, null)).toEqual({
      interno: { storePrice: 1000 },
      apagar: true,
      aviso: null,
    });
  });

  it('interno já tem preço: vale o do interno, só apaga do produto', () => {
    const m = migrateProduct({ price: 1100, storePrice: 1000 }, { storePrice: 2000 });
    expect(m).toEqual({ interno: {}, apagar: true, aviso: null });
    // O código novo já lia o mesmo preço antes da migração.
    expect(savedStorePrice({ storePrice: 1000 }, { storePrice: 2000 })).toBe(2000);
  });

  it('produto sem storePrice (novo ou já migrado): nada a mudar', () => {
    expect(isUnchanged(migrateProduct({ price: 1100 }, { storePrice: 1000 }))).toBe(true);
    expect(isUnchanged(migrateProduct({ price: 1100 }, null))).toBe(true);
  });

  it('storePrice que não é preço: apaga com aviso, sem gravar no interno', () => {
    for (const v of [0, -5, 'abc', null]) {
      const m = migrateProduct({ price: 1100, storePrice: v }, null);
      expect(m.interno).toEqual({});
      expect(m.apagar).toBe(true);
      expect(m.aviso).toMatch(/inválido/);
    }
  });

  it('dá o mesmo preço que o código novo lia antes da migração', () => {
    const cases: Array<[Record<string, unknown>, Record<string, unknown> | null]> = [
      [{ storePrice: 1000 }, null],
      [{ storePrice: 1000 }, { storePrice: 2000 }],
      [{}, { storePrice: 3000 }],
    ];
    for (const [p, i] of cases) {
      const m = migrateProduct(p, i);
      const after = { ...(i ?? {}), ...m.interno };
      expect(savedStorePrice({}, after)).toBe(savedStorePrice(p, i));
    }
  });
});
