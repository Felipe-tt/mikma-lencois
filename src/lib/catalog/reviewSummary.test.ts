import { describe, expect, it } from 'vitest';

import { addToSummary, changeInSummary, summarizeReviews } from './reviewSummary';

describe('resumo das avaliações', () => {
  it('sem avaliação: média zero', () => {
    expect(summarizeReviews([])).toEqual({ count: 0, average: 0, distribution: [0, 0, 0, 0, 0] });
  });

  it('média e distribuição', () => {
    const s = summarizeReviews([{ rating: 5 }, { rating: 4 }, { rating: 5 }, { rating: 1 }]);
    expect(s).toEqual({ count: 4, average: 3.75, distribution: [1, 0, 0, 1, 2] });
  });

  it('somar uma nova dá o mesmo que recalcular tudo', () => {
    const base = summarizeReviews([{ rating: 5 }, { rating: 2 }]);
    expect(addToSummary(base, 3)).toEqual(summarizeReviews([{ rating: 5 }, { rating: 2 }, { rating: 3 }]));
    expect(addToSummary(summarizeReviews([]), 4)).toEqual({ count: 1, average: 4, distribution: [0, 0, 0, 1, 0] });
  });

  it('mudar uma nota dá o mesmo que recalcular tudo', () => {
    const base = summarizeReviews([{ rating: 5 }, { rating: 2 }]);
    expect(changeInSummary(base, 2, 4)).toEqual(summarizeReviews([{ rating: 5 }, { rating: 4 }]));
    expect(changeInSummary(summarizeReviews([]), 2, 4).count).toBe(0);
  });
});
