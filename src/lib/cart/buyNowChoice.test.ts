import { expect, it } from 'vitest';

import { parseChoice } from './buyNowChoice';

const raw = JSON.stringify({ productId: 'p1', variantId: 'v2', qty: 3, swapSku: 'f1_u', at: 1_000 });

it('volta a escolha do mesmo produto por meia hora', () => {
  expect(parseChoice(raw, 'p1', 2_000)).toEqual({ variantId: 'v2', qty: 3, swapSku: 'f1_u' });
  expect(parseChoice(raw, 'p2', 2_000)).toBeNull();
  expect(parseChoice(raw, 'p1', 1_000 + 31 * 60_000)).toBeNull();
  expect(parseChoice('', 'p1')).toBeNull();
  expect(parseChoice('{quebrado', 'p1')).toBeNull();
});
