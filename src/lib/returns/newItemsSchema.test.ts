import { describe, it, expect } from 'vitest';

import { returnedSchema, newItemsSchema } from './newItemsSchema';

describe('returnedSchema', () => {
  it('aceita SKUs diferentes', () => {
    expect(
      returnedSchema.safeParse([
        { sku: 'a', quantity: 1 },
        { sku: 'b', quantity: 2 },
      ]).success,
    ).toBe(true);
  });
  it('recusa o mesmo SKU duas vezes (devolveria mais do que comprou)', () => {
    const r = returnedSchema.safeParse([
      { sku: 'a', quantity: 1 },
      { sku: 'a', quantity: 1 },
    ]);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe('Peça repetida na lista.');
  });
});

describe('newItemsSchema', () => {
  const newItem = (no: string) => ({ no, productId: 'p1', variantId: 'v1', quantity: 1 });
  it('uma peça nova por devolvida', () => {
    expect(newItemsSchema.safeParse([newItem('a'), newItem('b')]).success).toBe(true);
    expect(newItemsSchema.safeParse([newItem('a'), newItem('a')]).success).toBe(false);
  });
});
