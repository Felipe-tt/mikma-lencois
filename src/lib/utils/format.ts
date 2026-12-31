// Criar o formatador é a parte cara: um por preço pesava na abertura da loja
// em celular fraco.
const REAIS = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function formatCurrency(cents: number): string {
  return REAIS.format(cents / 100);
}

/**
 * Datas sempre no horário de Brasília. Sem o fuso, o servidor (UTC) e o
 * navegador formatavam diferente: avaliação feita depois das 21h aparecia
 * com o dia seguinte no HTML do servidor e o React reclamava da diferença
 * ao hidratar.
 */
export const TIME_ZONE = 'America/Sao_Paulo';

export function formatDate(iso: string | number | Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(iso));
}

export function formatDateTime(iso: string | number | Date): string {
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
export function tsToDate(val: unknown): Date {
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

/**
 * Dia e mês ("08/12") no horário de Brasília. Aceita só a data (2026-12-08,
 * que é aquele dia mesmo), data com hora e o Timestamp do Firestore; sem data
 * (ainda gravando no servidor), devolve vazio.
 */
export function formatDayMonth(val: unknown): string {
  if (!val) return '';
  const date = typeof val === 'string' && val.length === 10 ? new Date(`${val}T12:00:00-03:00`) : tsToDate(val);
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: TIME_ZONE });
}

/** Dia (AAAA-MM-DD) no horário de Brasília. */
export function dayBr(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/**
 * Meia-noite de hoje e o dia 1º do mês no horário de Brasília, em ISO UTC
 * (o formato do createdAt dos pedidos). O Brasil não tem horário de verão
 * desde 2019, então o fuso é sempre -03:00. Antes o painel usava o fuso
 * do aparelho: num celular fora do fuso, "hoje" e "no mês" cortavam na
 * hora errada.
 */
export function dayStartBr(now: Date = new Date()): string {
  return new Date(`${dayBr(now)}T00:00:00-03:00`).toISOString();
}
export function monthStartBr(now: Date = new Date()): string {
  return new Date(`${dayBr(now).slice(0, 8)}01T00:00:00-03:00`).toISOString();
}

/**
 * Data para quem não quer fazer conta: "hoje às 14:32", "ontem às 09:10",
 * "12/12 às 10:00" (com o ano, se for outro). Sempre no horário de Brasília.
 */
export function formatWhen(val: unknown, now: Date = new Date()): string {
  if (!val) return '-';
  const d = tsToDate(val);
  if (Number.isNaN(d.getTime()) || d.getTime() === 0) return '-';
  const time = new Intl.DateTimeFormat('pt-BR', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' }).format(d);
  const today = dayBr(now);
  const yesterday = dayBr(new Date(now.getTime() - 86_400_000));
  const day = dayBr(d);
  if (day === today) return `hoje às ${time}`;
  if (day === yesterday) return `ontem às ${time}`;
  const data = new Intl.DateTimeFormat(
    'pt-BR',
    day.slice(0, 4) === today.slice(0, 4)
      ? { timeZone: TIME_ZONE, day: '2-digit', month: '2-digit' }
      : { timeZone: TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric' },
  ).format(d);
  return `${data} às ${time}`;
}
