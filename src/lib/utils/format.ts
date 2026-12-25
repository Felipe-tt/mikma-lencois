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

/** Dia (AAAA-MM-DD) no horário de Brasília. */
export function diaBr(d: Date): string {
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
export function inicioDoDiaBr(agora: Date = new Date()): string {
  return new Date(`${diaBr(agora)}T00:00:00-03:00`).toISOString();
}
export function inicioDoMesBr(agora: Date = new Date()): string {
  return new Date(`${diaBr(agora).slice(0, 8)}01T00:00:00-03:00`).toISOString();
}

/**
 * Data para quem não quer fazer conta: "hoje às 14:32", "ontem às 09:10",
 * "12/12 às 10:00" (com o ano, se for outro). Sempre no horário de Brasília.
 */
export function formatQuando(val: unknown, agora: Date = new Date()): string {
  if (!val) return '-';
  const d = tsToDate(val);
  if (Number.isNaN(d.getTime()) || d.getTime() === 0) return '-';
  const hora = new Intl.DateTimeFormat('pt-BR', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' }).format(d);
  const hoje = diaBr(agora);
  const ontem = diaBr(new Date(agora.getTime() - 86_400_000));
  const dia = diaBr(d);
  if (dia === hoje) return `hoje às ${hora}`;
  if (dia === ontem) return `ontem às ${hora}`;
  const data = new Intl.DateTimeFormat(
    'pt-BR',
    dia.slice(0, 4) === hoje.slice(0, 4)
      ? { timeZone: TIME_ZONE, day: '2-digit', month: '2-digit' }
      : { timeZone: TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric' },
  ).format(d);
  return `${data} às ${hora}`;
}

/** "189,90" ou "189.90" ou "R$ 189,90" para centavos; null se não for valor. */
export function parseBrlToCents(raw: string): number | null {
  const t = raw.replace(/[R$\s]/g, '');
  if (!/^\d{1,3}(\.?\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(t)) return null;
  const norm = /,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  const n = Math.round(Number(norm) * 100);
  return Number.isFinite(n) && n > 0 ? n : null;
}
