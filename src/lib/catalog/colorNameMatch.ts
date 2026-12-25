import { editDistance } from '@/lib/shared/editDistance';

/**
 * Nome de cor escrito à mão, sempre do mesmo jeito: "azul marinho",
 * "AZUL MARINHO" e " Azul  marinho " viram "Azul Marinho". Erros de
 * digitação ("Azul marinhoo", "Azul marino") são detectados comparando com
 * as cores que a loja já usa e com a paleta conhecida.
 */

const LOWER_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'com']);

/** "  azul   MARINHO " → "Azul Marinho"; "off-white" → "Off-White"; "rosa de chá" → "Rosa de Chá". */
export function formatColorName(raw: string): string {
  const words = raw.trim().replace(/\s+/g, ' ').toLowerCase().split(' ').filter(Boolean);
  return words
    .map((w, i) =>
      i > 0 && LOWER_WORDS.has(w)
        ? w
        : w
            .split('-')
            .map(p => p.charAt(0).toUpperCase() + p.slice(1))
            .join('-'),
    )
    .join(' ');
}

/** Chave para comparar: sem acento, sem maiúscula, sem pontuação e sem letra repetida ("Marinhoo" = "marinho"). */
export function colorKey(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/(.)\1+/g, '$1');
}

/** Cores ordenadas da mais parecida com o que foi digitado para a menos. */
export function sortBySimilarity(typed: string, names: string[]): string[] {
  const key = colorKey(typed);
  return [...names].sort(
    (x, y) => editDistance(key, colorKey(x)) - editDistance(key, colorKey(y)) || x.localeCompare(y, 'pt-BR'),
  );
}

type ColorMatch =
  | { kind: 'none' }
  /** Mesma cor escrita de outro jeito: usar `name` (forma já usada na loja). */
  | { kind: 'same'; name: string }
  /** Parece erro de digitação de `name`: perguntar. */
  | { kind: 'typo'; name: string };

/**
 * Compara o que foi digitado com nomes conhecidos (os da loja primeiro, a
 * paleta depois). Tolerância: 1 letra até 6 letras, 2 a partir de 7.
 */
export function matchColorName(typed: string, known: string[]): ColorMatch {
  const key = colorKey(typed);
  if (!key) return { kind: 'none' };
  let best: { name: string; dist: number } | null = null;
  for (const name of known) {
    const k = colorKey(name);
    if (!k) continue;
    if (k === key) return { kind: 'same', name: formatColorName(name) };
    const limit = Math.max(key.length, k.length) >= 7 ? 2 : 1;
    if (Math.abs(k.length - key.length) > limit) continue;
    const d = editDistance(key, k);
    if (d <= limit && (!best || d < best.dist)) best = { name, dist: d };
  }
  return best ? { kind: 'typo', name: formatColorName(best.name) } : { kind: 'none' };
}
