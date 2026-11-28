import { timingSafeEqual } from 'node:crypto';

/**
 * Compara um segredo guardado (token de link, código) com o que chegou, em
 * tempo constante. Com ===, a resposta demora um pouco mais quanto mais
 * letras do começo batem, e dá para ir descobrindo o token pelo tempo.
 */
export function sameSecret(stored: unknown, given: unknown): boolean {
  if (typeof stored !== 'string' || typeof given !== 'string' || !stored) return false;
  const a = Buffer.from(stored);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}
