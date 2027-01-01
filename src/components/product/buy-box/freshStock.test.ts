import { afterEach, describe, expect, it, vi } from 'vitest';

import { freshStock, shortStock } from './freshStock';

afterEach(() => vi.unstubAllGlobals());
const answer = (body: unknown, ok = true) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok, json: async () => body })),
  );

describe('estoque na hora de comprar', () => {
  it('conta a peça e a fronha da troca', async () => {
    answer({ p1_v1: 5, f1_v1: 4 });
    expect(await freshStock({ sku: 'p1_v1' })).toBe(5);
    expect(await freshStock({ sku: 'p1_v1', swapSku: 'f1_v1', swapQtyPerUnit: 2 })).toBe(2);
  });
  it('sem resposta não trava a compra', async () => {
    answer({}, false);
    expect(await freshStock({ sku: 'p1_v1' })).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('rede')));
    expect(await freshStock({ sku: 'p1_v1' })).toBeUndefined();
    expect(shortStock(undefined, 3)).toBeNull();
  });
  it('diz o que fazer', () => {
    expect(shortStock(3, 3)).toBeNull();
    expect(shortStock(0, 1)).toContain('esgotar');
    expect(shortStock(1, 2)).toContain('resta 1 peça');
    expect(shortStock(2, 3)).toContain('restam 2 peças');
  });
});
