import { cacheLife, cacheTag } from 'next/cache';

import { adminDb } from '@/lib/firebase/admin';

export interface GoogleRating {
  rating: number;
  count: number;
  url: string;
}

/** Dado do Google guardado há mais que isso não aparece (termos da Places API: até 30 dias). */
const MAX_AGE_MS = 30 * 86_400_000;

/** Só link https para o Google (o selo nunca leva para outro site). */
function isGoogleMapsUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      (u.hostname === 'google.com' || u.hostname.endsWith('.google.com'))
    );
  } catch {
    return false;
  }
}

/** Converte o documento settings/googleRating; null se não há nota para mostrar. */
export function toGoogleRating(data: Record<string, unknown> | undefined, now = Date.now()): GoogleRating | null {
  if (!data) return null;
  const { rating, userRatingCount, mapsUri, updatedAt } = data;
  if (typeof rating !== 'number' || rating < 1 || rating > 5) return null;
  if (typeof userRatingCount !== 'number' || userRatingCount < 1) return null;
  if (!isGoogleMapsUrl(mapsUri)) return null;
  const at =
    updatedAt && typeof (updatedAt as { toMillis?: unknown }).toMillis === 'function'
      ? (updatedAt as { toMillis(): number }).toMillis()
      : NaN;
  if (!(now - at <= MAX_AGE_MS)) return null;
  return { rating: Math.round(rating * 10) / 10, count: userRatingCount, url: mapsUri };
}

/**
 * Nota da loja no Google, gravada uma vez por dia pelo workflow
 * "Google · nota da loja". Em cache por horas: muda no máximo uma vez ao dia.
 */
export async function getGoogleRating(): Promise<GoogleRating | null> {
  'use cache';
  cacheTag('google-rating');
  try {
    const snap = await adminDb.collection('settings').doc('googleRating').get();
    cacheLife('hours');
    return toGoogleRating(snap.data());
  } catch {
    cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
    return null;
  }
}
