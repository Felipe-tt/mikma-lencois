import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/admin', () => ({ adminDb: {} }));
vi.mock('next/cache', () => ({ cacheLife: () => {}, cacheTag: () => {} }));

const { toGoogleRating } = await import('@/lib/content/googleRating');

const NOW = Date.UTC(2026, 11, 7);
const at = (ms: number) => ({ toMillis: () => ms });
const ok = {
  rating: 4.84,
  userRatingCount: 23,
  mapsUri: 'https://maps.google.com/?cid=123',
  updatedAt: at(NOW - 3_600_000),
};

describe('toGoogleRating', () => {
  it('nota válida vira o selo, arredondada em uma casa', () => {
    expect(toGoogleRating(ok, NOW)).toEqual({ rating: 4.8, count: 23, url: 'https://maps.google.com/?cid=123' });
  });

  it('sem documento, sem nota ou sem avaliações não mostra', () => {
    expect(toGoogleRating(undefined, NOW)).toBeNull();
    expect(toGoogleRating({ ...ok, rating: null }, NOW)).toBeNull();
    expect(toGoogleRating({ ...ok, rating: 7 }, NOW)).toBeNull();
    expect(toGoogleRating({ ...ok, userRatingCount: 0 }, NOW)).toBeNull();
  });

  it('link só para o Google, em https', () => {
    for (const mapsUri of [
      'http://maps.google.com/?cid=1',
      'https://evil.com/?google.com',
      'https://google.com.evil.com/',
      'javascript:alert(1)',
      'https://user:x@maps.google.com/',
      '',
    ]) {
      expect(toGoogleRating({ ...ok, mapsUri }, NOW)).toBeNull();
    }
  });

  it('dado com mais de 30 dias ou sem data sai do ar', () => {
    expect(toGoogleRating({ ...ok, updatedAt: at(NOW - 31 * 86_400_000) }, NOW)).toBeNull();
    expect(toGoogleRating({ ...ok, updatedAt: undefined }, NOW)).toBeNull();
  });
});
