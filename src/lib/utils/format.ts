export function formatCurrency(cents: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(cents / 100);
}

/**
 * Datas sempre no horário de Brasília. Sem o fuso, o servidor (UTC) e o
 * navegador formatavam diferente: avaliação feita depois das 21h aparecia
 * com o dia seguinte no HTML do servidor e o React reclamava da diferença
 * ao hidratar.
 */
const TIME_ZONE = 'America/Sao_Paulo';

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(iso));
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** Converte Firestore Timestamp { seconds, nanoseconds } ou string ISO para Date */
function tsToDate(val: unknown): Date {
  if (!val) return new Date(0);
  if (val instanceof Date) return val;
  if (typeof val === 'string') return new Date(val);
  if (typeof val === 'object' && 'seconds' in (val as object)) {
    return new Date((val as { seconds: number }).seconds * 1000);
  }
  return new Date(0);
}

export function formatTs(val: unknown): string {
  return formatDate(tsToDate(val).toISOString());
}

export function formatTsDateTime(val: unknown): string {
  return formatDateTime(tsToDate(val).toISOString());
}

/** "189,90" ou "189.90" ou "R$ 189,90" para centavos; null se não for valor. */
export function parseBrlToCents(raw: string): number | null {
  const t = raw.replace(/[R$\s]/g, '');
  if (!/^\d{1,3}(\.?\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(t)) return null;
  const norm = /,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  const n = Math.round(Number(norm) * 100);
  return Number.isFinite(n) && n > 0 ? n : null;
}
