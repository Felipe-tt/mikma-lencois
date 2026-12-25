import { describe, expect, it } from 'vitest';

import { applyPriceChange, bulkChangesSchema, bulkUpdateFor, currentStorePrice } from '@/lib/catalog/bulkProducts';

const rule = { pct: 10, rounding: 'exato' as const };

describe('alteração em massa de produtos', () => {
  it('preço novo, % e valor somado partem do preço da loja física', () => {
    expect(applyPriceChange(10000, { mode: 'set', cents: 12990 })).toBe(12990);
    expect(applyPriceChange(10000, { mode: 'pct', pct: 10 })).toBe(11000);
    expect(applyPriceChange(10000, { mode: 'pct', pct: -15 })).toBe(8500);
    expect(applyPriceChange(10000, { mode: 'add', cents: -2500 })).toBe(7500);
  });

  it('preço que ficaria zero ou negativo não vale', () => {
    expect(applyPriceChange(1000, { mode: 'add', cents: -1000 })).toBeNull();
    expect(applyPriceChange(1000, { mode: 'add', cents: -5000 })).toBeNull();
  });

  it('produto antigo sem preço da loja usa o do site', () => {
    expect(currentStorePrice({ price: 9990 })).toBe(9990);
    expect(currentStorePrice({ price: 9990, storePrice: 9000 })).toBe(9000);
  });

  it('preço do site sai da regra das configurações', () => {
    expect(bulkUpdateFor({ price: 11000, storePrice: 10000 }, { price: { mode: 'set', cents: 20000 } }, rule)).toEqual({
      update: { storePrice: 20000, price: 22000 },
    });
  });

  it('visibilidade e peso sem mexer no preço', () => {
    expect(bulkUpdateFor({ price: 100 }, { active: false, weightKg: 0.75 }, rule)).toEqual({
      update: { active: false, weightKg: 0.75 },
    });
  });

  it('pedido vazio, % zero ou campo desconhecido é recusado', () => {
    expect(bulkChangesSchema.safeParse({}).success).toBe(false);
    expect(bulkChangesSchema.safeParse({ price: { mode: 'pct', pct: 0 } }).success).toBe(false);
    expect(bulkChangesSchema.safeParse({ active: true, name: 'x' }).success).toBe(false);
    expect(bulkChangesSchema.safeParse({ price: { mode: 'set', cents: 1.5 } }).success).toBe(false);
  });
});
