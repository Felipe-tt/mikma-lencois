// Sem node:crypto (lib/catalog/reviews.ts): este roda também no navegador.
/** Total, média e quantas de cada nota (índice 0 = 1 estrela). */
export interface ReviewSummary {
  count: number;
  average: number;
  distribution: [number, number, number, number, number];
}

export function summarizeReviews(reviews: Array<{ rating: number }>): ReviewSummary {
  const distribution: ReviewSummary['distribution'] = [0, 0, 0, 0, 0];
  let sum = 0;
  for (const r of reviews) {
    sum += r.rating;
    const n = Math.round(r.rating);
    if (n >= 1 && n <= 5) distribution[n - 1]++;
  }
  return { count: reviews.length, average: reviews.length ? sum / reviews.length : 0, distribution };
}

/** Resumo depois de uma avaliação nova (a tela soma sem recarregar). */
export function addToSummary(s: ReviewSummary, rating: number): ReviewSummary {
  const count = s.count + 1;
  const distribution = [...s.distribution] as ReviewSummary['distribution'];
  const n = Math.round(rating);
  if (n >= 1 && n <= 5) distribution[n - 1]++;
  return { count, average: (s.average * s.count + rating) / count, distribution };
}

/** Resumo depois de mudar a nota de uma avaliação que já contava. */
export function changeInSummary(s: ReviewSummary, from: number, to: number): ReviewSummary {
  if (!s.count) return s;
  const distribution = [...s.distribution] as ReviewSummary['distribution'];
  distribution[from - 1] = Math.max(0, distribution[from - 1] - 1);
  distribution[to - 1]++;
  return { count: s.count, average: (s.average * s.count - from + to) / s.count, distribution };
}

/** Resposta da loja numa avaliação: tamanho máximo. */
export const REPLY_MAX = 600;
