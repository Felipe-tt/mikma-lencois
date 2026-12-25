import { TIME_ZONE } from '@/lib/utils/format';
/**
 * src/lib/content/christmas.ts
 * Contagem para o Natal do modo natalino (chave no painel, settings.christmasMode).
 * Conta em dias de calendário no horário de Brasília, que é onde a loja está.
 */

/** Dia, mês e ano de um instante no horário de Brasília. */
function brDate(ms: number): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

/**
 * Dias até o próximo 25 de dezembro. 0 no próprio dia de Natal; depois dele
 * conta para o Natal do ano seguinte.
 */
export function daysUntilChristmas(nowMs: number): number {
  const { y, m, d } = brDate(nowMs);
  const today = Date.UTC(y, m - 1, d);
  let xmas = Date.UTC(y, 11, 25);
  if (today > xmas) xmas = Date.UTC(y + 1, 11, 25);
  return Math.round((xmas - today) / 86_400_000);
}

/** Frase da contagem para a faixa do topo e o banner. */
export function christmasCountdownText(nowMs: number): string {
  const days = daysUntilChristmas(nowMs);
  if (days === 0) return 'Feliz Natal!';
  if (days === 1) return 'Amanhã é Natal';
  if (days > 60) return 'Boas festas';
  return `Faltam ${days} dias para o Natal`;
}
