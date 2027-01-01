import { TIME_ZONE } from '@/lib/utils/format';
// Modelo de horário de funcionamento, estilo Google Business.
// Cada dia pode ter múltiplos intervalos (ex: 07:00–12:00 e 13:00–17:00).
// Serializado como JSON dentro de StoreSettings.businessHours (string).

export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export const WEEKDAYS: Array<{ key: WeekdayKey; label: string; short: string }> = [
  { key: 'mon', label: 'Segunda-feira', short: 'Seg' },
  { key: 'tue', label: 'Terça-feira', short: 'Ter' },
  { key: 'wed', label: 'Quarta-feira', short: 'Qua' },
  { key: 'thu', label: 'Quinta-feira', short: 'Qui' },
  { key: 'fri', label: 'Sexta-feira', short: 'Sex' },
  { key: 'sat', label: 'Sábado', short: 'Sáb' },
  { key: 'sun', label: 'Domingo', short: 'Dom' },
];

export interface TimeRange {
  open: string; // "HH:mm", 24h
  close: string; // "HH:mm", 24h
}

export interface DayHours {
  closed: boolean;
  ranges: TimeRange[]; // ignorado se closed = true
}

/**
 * Dias com horário próprio (fim de ano, feriado), chave "AAAA-MM-DD" no fuso
 * da loja. Valem por cima do horário da semana em tudo que olha o horário:
 * "aberto agora", WhatsApp, retirada e entrega local.
 */
type SpecialDays = Record<string, DayHours>;

export type BusinessHours = Record<WeekdayKey, DayHours> & { especiais?: SpecialDays };

export const DEFAULT_BUSINESS_HOURS: BusinessHours = {
  mon: { closed: false, ranges: [{ open: '08:00', close: '18:00' }] },
  tue: { closed: false, ranges: [{ open: '08:00', close: '18:00' }] },
  wed: { closed: false, ranges: [{ open: '08:00', close: '18:00' }] },
  thu: { closed: false, ranges: [{ open: '08:00', close: '18:00' }] },
  fri: { closed: false, ranges: [{ open: '08:00', close: '18:00' }] },
  sat: { closed: false, ranges: [{ open: '08:00', close: '12:00' }] },
  sun: { closed: true, ranges: [] },
};

/** Horário da semana, com os dias especiais do fim de ano por cima (se ligado). */
export function parseBusinessHours(json: string | undefined | null, holidayJson?: string | null): BusinessHours {
  const base = parseWeekHours(json);
  const holiday = parseHolidayHours(holidayJson);
  return holiday.on && Object.keys(holiday.days).length ? { ...base, especiais: holiday.days } : base;
}

function parseWeekHours(json: string | undefined | null): BusinessHours {
  if (!json) return DEFAULT_BUSINESS_HOURS;
  try {
    const parsed = JSON.parse(json);
    // Valida estrutura mínima, se algo estiver corrompido, cai pro default
    const result = {} as BusinessHours;
    for (const { key } of WEEKDAYS) {
      const day = parsed[key];
      if (day && typeof day === 'object' && Array.isArray(day.ranges)) {
        result[key] = {
          closed: !!day.closed,
          ranges: day.ranges.filter(
            (r: unknown): r is TimeRange =>
              !!r &&
              typeof r === 'object' &&
              typeof (r as TimeRange).open === 'string' &&
              typeof (r as TimeRange).close === 'string',
          ),
        };
      } else {
        result[key] = DEFAULT_BUSINESS_HOURS[key];
      }
    }
    return result;
  } catch {
    return DEFAULT_BUSINESS_HOURS;
  }
}

export function serializeBusinessHours(hours: BusinessHours): string {
  return JSON.stringify(hours);
}

function timeToMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * Calcula o status "aberto agora / fechado" considerando o fuso horário
 * informado (IANA, ex: "America/Sao_Paulo"). Sem fuso explícito, usa o
 * horário local do servidor, por isso o fuso deve sempre ser passado
 * a partir das configurações da loja.
 */
interface OpenStatus {
  isOpen: boolean;
  // Próxima mudança de estado, em texto pronto para exibir.
  nextChangeLabel: string;
  // Intervalo atual ou próximo, se houver.
  currentOrNextRange: TimeRange | null;
}

const DOW_TO_KEY: WeekdayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// Um formatador por fuso: criar é caro, e o horário é lido em vários lugares da página.
const relogios = new Map<string, Intl.DateTimeFormat>();
function relogio(timeZone: string) {
  let fmt = relogios.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    relogios.set(timeZone, fmt);
  }
  return fmt;
}

function nowInTimeZone(timeZone: string, at: Date = new Date()): { dow: number; minutes: number; date: string } {
  const parts = relogio(timeZone).formatToParts(at);
  const part = (t: string) => parts.find(p => p.type === t)?.value ?? '';
  const date = `${part('year')}-${part('month')}-${part('day')}`;
  const weekdayStr = parts.find(p => p.type === 'weekday')?.value ?? 'Sun';
  const hourStr = parts.find(p => p.type === 'hour')?.value ?? '00';
  const minuteStr = parts.find(p => p.type === 'minute')?.value ?? '00';
  const dowMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const dow = dowMap[weekdayStr] ?? 0;
  // hour can be "24" at midnight in some environments, normalize
  let hour = parseInt(hourStr, 10);
  if (hour === 24) hour = 0;
  const minutes = hour * 60 + parseInt(minuteStr, 10);
  return { dow, minutes, date };
}

/** Data de hoje ("AAAA-MM-DD") no fuso da loja. */
export function dateIn(timeZone = TIME_ZONE, at: Date = new Date()): string {
  return nowInTimeZone(timeZone, at).date;
}

/** "AAAA-MM-DD" somado de n dias (conta no calendário, sem fuso). */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Dia da semana (0 = domingo) de um "AAAA-MM-DD". */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Horário que vale num dia: o especial, se houver, senão o da semana. */
export function hoursOn(hours: BusinessHours, date: string): DayHours & { special: boolean } {
  const special = hours.especiais?.[date];
  if (special) return { ...special, special: true };
  return { ...hours[DOW_TO_KEY[weekdayOf(date)]], special: false };
}

// Com dias especiais (férias de duas semanas) o próximo dia aberto pode
// estar longe: procura mais à frente.
const lookahead = (hours: BusinessHours) => (hours.especiais ? 60 : 7);

/** "amanhã", "segunda" ou, depois de uma semana, "dia 04/01". */
function dayLabelAhead(i: number, date: string, full: boolean): string {
  if (i === 1) return 'amanhã';
  if (i < 7) {
    const label = WEEKDAYS.find(w => w.key === DOW_TO_KEY[weekdayOf(date)])!.label.toLowerCase();
    return full ? label : label.split('-')[0];
  }
  return `dia ${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

export function getOpenStatus(hours: BusinessHours, timeZone = TIME_ZONE, at: Date = new Date()): OpenStatus {
  const { minutes, date } = nowInTimeZone(timeZone, at);
  const today = hoursOn(hours, date);

  if (!today.closed) {
    for (const range of today.ranges) {
      const o = timeToMinutes(range.open);
      const c = timeToMinutes(range.close);
      if (minutes >= o && minutes < c) {
        return {
          isOpen: true,
          nextChangeLabel: `Fecha às ${range.close}`,
          currentOrNextRange: range,
        };
      }
    }
    // Ainda não abriu hoje, próximo intervalo do dia
    const upcoming = today.ranges
      .filter(r => timeToMinutes(r.open) > minutes)
      .sort((a, b) => timeToMinutes(a.open) - timeToMinutes(b.open))[0];
    if (upcoming) {
      return {
        isOpen: false,
        nextChangeLabel: `Abre hoje às ${upcoming.open}`,
        currentOrNextRange: upcoming,
      };
    }
  }

  // Procura o próximo dia com horário definido
  for (let i = 1; i <= lookahead(hours); i++) {
    const nextDate = addDays(date, i);
    const nextDay = hoursOn(hours, nextDate);
    if (!nextDay.closed && nextDay.ranges.length > 0) {
      const sorted = [...nextDay.ranges].sort((a, b) => timeToMinutes(a.open) - timeToMinutes(b.open));
      const dayLabel = dayLabelAhead(i, nextDate, true);
      return {
        isOpen: false,
        nextChangeLabel: `Abre ${dayLabel} às ${sorted[0].open}`,
        currentOrNextRange: sorted[0],
      };
    }
  }

  return { isOpen: false, nextChangeLabel: 'Fechado', currentOrNextRange: null };
}

/** Formata os intervalos de um dia em texto curto, ex: "07:00–12:00, 13:00–17:00" */
function formatDayRanges(day: DayHours): string {
  if (day.closed || day.ranges.length === 0) return 'Fechado';
  return day.ranges.map(r => `${r.open}–${r.close}`).join(', ');
}

/** Agrupa dias consecutivos com o mesmo horário, ex: "Seg–Sex: 08:00–18:00" */
export function groupConsecutiveDays(hours: BusinessHours): Array<{ label: string; text: string; ranges: string[] }> {
  const groups: Array<{ label: string; text: string; ranges: string[] }> = [];
  let i = 0;
  while (i < WEEKDAYS.length) {
    const day = WEEKDAYS[i];
    const dayHours = hours[day.key];
    const text = formatDayRanges(dayHours);
    let j = i;
    while (j + 1 < WEEKDAYS.length && formatDayRanges(hours[WEEKDAYS[j + 1].key]) === text) {
      j++;
    }
    const label = i === j ? WEEKDAYS[i].short : `${WEEKDAYS[i].short}–${WEEKDAYS[j].short}`;
    // Turnos separados (ex: manhã e tarde com intervalo pro almoço) viram
    // uma linha cada, em vez de um texto só espremido com vírgula, muito
    // mais legível quando o dia tem 2+ intervalos.
    const ranges =
      dayHours.closed || dayHours.ranges.length === 0 ? ['Fechado'] : dayHours.ranges.map(r => `${r.open}–${r.close}`);
    groups.push({ label, text, ranges });
    i = j + 1;
  }
  return groups;
}

interface DispatchWindow {
  /** Dá para sair hoje. */
  today: boolean;
  /** "hoje", "amanhã" ou o dia da semana ("sábado"). */
  dayLabel: string;
  /** Horário a partir do qual sai, quando a loja ainda não abriu (ex.: "08:00"). */
  from: string | null;
  /** Dia em que sai ("AAAA-MM-DD", no fuso da loja). */
  date: string;
}

/**
 * Quando sai um pedido feito agora pela entrega local (Uber) ou fica pronto
 * para retirar: hoje, se a loja está aberta com pelo menos `prepMinutes`
 * até fechar (ou ainda abre hoje), senão no próximo dia de funcionamento.
 * Antes o site prometia "Entrega hoje" até de madrugada e no domingo.
 */
export function nextDispatchWindow(
  hours: BusinessHours,
  at: Date = new Date(),
  timeZone = TIME_ZONE,
  prepMinutes = 60,
): DispatchWindow | null {
  const { minutes, date } = nowInTimeZone(timeZone, at);
  const today = hoursOn(hours, date);
  if (!today.closed) {
    const ranges = [...today.ranges].sort((a, b) => timeToMinutes(a.open) - timeToMinutes(b.open));
    for (const r of ranges) {
      const open = timeToMinutes(r.open);
      const close = timeToMinutes(r.close);
      const start = Math.max(open, minutes);
      if (close - start >= prepMinutes) {
        return { today: true, dayLabel: 'hoje', from: minutes < open ? r.open : null, date };
      }
    }
  }
  for (let i = 1; i <= lookahead(hours); i++) {
    const nextDate = addDays(date, i);
    const day = hoursOn(hours, nextDate);
    if (day.closed || !day.ranges.length) continue;
    const first = [...day.ranges].sort((a, b) => timeToMinutes(a.open) - timeToMinutes(b.open))[0];
    return { today: false, dayLabel: dayLabelAhead(i, nextDate, false), from: first.open, date: nextDate };
  }
  return null;
}

// ── Horário de fim de ano ────────────────────────────────────────────────
// Editado no card "Modo Natal" do painel (StoreSettings.holidayHours, JSON).
// Os dias marcados valem por cima do horário da semana e a página inicial
// mostra o calendário enquanto houver dia marcado pela frente.

export interface HolidayHours {
  on: boolean;
  title: string;
  note: string;
  days: SpecialDays;
}

export const HOLIDAY_TITLE = 'Horário de fim de ano';
const EMPTY_HOLIDAY: HolidayHours = { on: false, title: '', note: '', days: {} };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function parseHolidayHours(json: string | undefined | null): HolidayHours {
  if (!json) return EMPTY_HOLIDAY;
  try {
    const raw = JSON.parse(json) as Partial<HolidayHours>;
    const days: SpecialDays = {};
    for (const [date, d] of Object.entries(raw.days ?? {})) {
      if (!DATE_RE.test(date) || !d || typeof d !== 'object') continue;
      const ranges = (Array.isArray(d.ranges) ? d.ranges : [])
        .filter(r => r && TIME_RE.test(r.open) && TIME_RE.test(r.close) && r.open < r.close)
        .map(r => ({ open: r.open, close: r.close }))
        .sort((a, b) => a.open.localeCompare(b.open));
      // Aberto sem nenhum horário válido não diz nada: o dia fica normal.
      if (!d.closed && !ranges.length) continue;
      days[date] = d.closed ? { closed: true, ranges: [] } : { closed: false, ranges };
    }
    return {
      on: !!raw.on,
      title: typeof raw.title === 'string' ? raw.title.slice(0, 60) : '',
      note: typeof raw.note === 'string' ? raw.note.slice(0, 200) : '',
      days,
    };
  } catch {
    return EMPTY_HOLIDAY;
  }
}

export function serializeHolidayHours(h: HolidayHours): string {
  const days = Object.fromEntries(Object.entries(h.days).sort(([a], [b]) => a.localeCompare(b)));
  return JSON.stringify({ ...h, days });
}

/** "07:15" vira "7h15"; "08:00" vira "8h". */
export function shortTime(t: string): string {
  const [h, m] = t.split(':');
  return `${Number(h)}h${m === '00' ? '' : m}`;
}

export type HolidayTile =
  | { kind: 'day'; date: string; hours: DayHours; special: boolean }
  | { kind: 'break'; from: string; to: string; back: string | null };

/**
 * Dias que a página inicial mostra, de hoje até o primeiro dia aberto depois
 * do último dia marcado. Três ou mais dias fechados em seguida, com algum
 * marcado, viram um bloco só ("Férias coletivas"). Vazio quando já passou.
 */
export function holidayTimeline(hours: BusinessHours, today: string): HolidayTile[] {
  const dates = Object.keys(hours.especiais ?? {}).sort();
  if (!dates.length) return [];
  let end = dates[dates.length - 1];
  // Inclui o dia da volta: o primeiro dia aberto depois do último marcado.
  for (let i = 1; i <= 14; i++) {
    const d = addDays(end, i);
    const h = hoursOn(hours, d);
    if (!h.closed && h.ranges.length) {
      end = d;
      break;
    }
  }
  if (today > end) return [];
  // Monta desde o primeiro dia marcado e só no fim tira o que já passou:
  // no meio das férias o bloco continua mostrando o período inteiro.
  // Hoje entra na fita se faltar até duas semanas para o primeiro dia marcado.
  const start = today < dates[0] && addDays(today, 14) >= dates[0] ? today : dates[0];

  const days: Array<{ date: string; hours: DayHours; special: boolean }> = [];
  for (let d = start; d <= end && days.length < 70; d = addDays(d, 1)) {
    const h = hoursOn(hours, d);
    days.push({ date: d, hours: { closed: h.closed || !h.ranges.length, ranges: h.ranges }, special: h.special });
  }

  const tiles: HolidayTile[] = [];
  for (let i = 0; i < days.length; i++) {
    if (days[i].hours.closed) {
      let j = i;
      while (j + 1 < days.length && days[j + 1].hours.closed) j++;
      // O bloco vai do primeiro ao último dia marcado; um domingo comum
      // colado nas férias continua sendo um dia à parte.
      let a = i;
      let z = j;
      while (a <= z && !days[a].special) a++;
      while (z >= a && !days[z].special) z--;
      if (z - a + 1 >= 3) {
        for (let k = i; k < a; k++) tiles.push({ kind: 'day', ...days[k] });
        const next = days[j + 1];
        tiles.push({ kind: 'break', from: days[a].date, to: days[z].date, back: next ? next.date : null });
        for (let k = z + 1; k <= j; k++) tiles.push({ kind: 'day', ...days[k] });
        i = j;
        continue;
      }
    }
    tiles.push({ kind: 'day', ...days[i] });
  }
  return tiles.filter(t => (t.kind === 'day' ? t.date : t.to) >= today);
}

/** O que está errado nos horários de um dia ('' se nada). */
export function rangesError(ranges: TimeRange[]): string {
  if (!ranges.length) return 'Coloque pelo menos um horário.';
  const sorted = [...ranges].sort((a, b) => a.open.localeCompare(b.open));
  for (const r of sorted) {
    if (!r.open || !r.close) return 'Preencha a hora de abrir e de fechar.';
    if (r.open >= r.close) return 'A hora de fechar precisa ser depois da de abrir.';
  }
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].open < sorted[i - 1].close) return 'Os horários estão se sobrepondo.';
  }
  return '';
}

const addHours = (time: string, hours: number): string => {
  const [h, m] = time.split(':').map(Number);
  const total = Math.min(23 * 60 + 59, ((h || 0) + hours) * 60 + (m || 0));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

/** O último horário do dia passa direto pelo almoço: dá para abrir uma pausa nele. */
export function hasLunch(ranges: TimeRange[]): boolean {
  const last = ranges.at(-1);
  return !!last && last.open < '12:00' && last.close > '13:00';
}

/**
 * Abre a pausa do almoço (8h às 18h vira 8h às 12h e 13h às 18h). Antes o
 * botão punha um horário a mais depois do fechamento, e a loja ficava aberta
 * até as 23h. Sem almoço no meio, sugere outro horário em seguida.
 */
export function addPause(ranges: TimeRange[]): TimeRange[] {
  const last = ranges.at(-1);
  if (!last) return [{ open: '08:00', close: '18:00' }];
  if (hasLunch(ranges)) {
    return [...ranges.slice(0, -1), { open: last.open, close: '12:00' }, { open: '13:00', close: last.close }];
  }
  const open = addHours(last.close, 1);
  return [...ranges, { open, close: addHours(open, 4) }];
}
