import { describe, expect, it } from 'vitest';

import { chunks, KEEP, splitHistory } from './inventoryHistoryArchive';

describe('splitHistory', () => {
  it('não mexe em histórico dentro do limite', () => {
    expect(splitHistory([1, 2, 3], 5)).toEqual([[], [1, 2, 3]]);
    expect(splitHistory(Array.from({ length: KEEP }, (_, i) => i))[0]).toHaveLength(0);
  });

  it('arquiva as mais antigas e deixa as últimas', () => {
    expect(splitHistory([1, 2, 3, 4, 5], 2)).toEqual([
      [1, 2, 3],
      [4, 5],
    ]);
  });
});

describe('chunks', () => {
  it('divide sem perder nem repetir entradas', () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunks([], 2)).toEqual([]);
  });
});
