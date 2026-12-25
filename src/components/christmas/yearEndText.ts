import {
  addDays,
  dateIn,
  getOpenStatus,
  holidayTimeline,
  hoursOn,
  shortTime,
  type BusinessHours,
  type DayHours,
  type HolidayTile,
} from '@/lib/content/businessHours';
import { TIME_ZONE } from '@/lib/utils/format';

/**
 * Texto do aviso de fim de ano da página inicial (FimDeAno), em frases
 * normais, na ordem em que o cliente pergunta: está aberto agora e até
 * quando, quando fecha e quando volta, os dias com horário diferente e o
 * que acontece com o pedido feito pelo site.
 */

type Break = Extract<HolidayTile, { kind: 'break' }>;
type Day = Extract<HolidayTile, { kind: 'day' }>;

const WEEK = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MONTH = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

const weekday = (d: string) => WEEK[new Date(`${d}T12:00:00Z`).getUTCDay()];
const dayMonth = (d: string) => `${Number(d.slice(8, 10))} de ${MONTH[Number(d.slice(5, 7)) - 1]}`;
/** "amanhã, 4 de janeiro" perto de hoje; senão "segunda, 4 de janeiro". */
const when = (d: string, today: string) => {
  if (d === today) return `hoje, ${dayMonth(d)}`;
  return d === addDays(today, 1) ? `amanhã, ${dayMonth(d)}` : `${weekday(d)}, ${dayMonth(d)}`;
};
/** "de 25 a 27 de dezembro" ou "de 25 de dezembro a 3 de janeiro". */
const span = (a: string, b: string) =>
  a.slice(0, 7) === b.slice(0, 7)
    ? `de ${Number(a.slice(8, 10))} a ${dayMonth(b)}`
    : `de ${dayMonth(a)} a ${dayMonth(b)}`;
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const hoursText = (h: DayHours) => h.ranges.map(r => `das ${shortTime(r.open)} às ${shortTime(r.close)}`).join(' e ');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const shortTimes = (s: string) =>
  s.replace(/\b(\d{2}):(\d{2})\b/g, (_, h: string, m: string) => shortTime(`${h}:${m}`));

/** Primeiro dia com a loja aberta depois de hoje. */
function nextOpenDay(hours: BusinessHours, today: string): string | null {
  for (let i = 1; i <= 60; i++) {
    const d = addDays(today, i);
    const h = hoursOn(hours, d);
    if (!h.closed && h.ranges.length) return d;
  }
  return null;
}

interface HolidayNotice {
  /** Aberto ou fechado agora (vazio nas férias, que já dizem). */
  now: string;
  /** Até quando fica fechada e quando volta. */
  season: string;
  /** O que acontece com os pedidos do site. */
  orders: string;
  /** Dias marcados fora das férias: horário especial ou fechado. */
  days: Array<{ date: string; label: string; hours: string; closed: boolean }>;
  /** Dia da volta das férias, para a folhinha ao lado do texto. */
  back: { date: string; day: number; month: string; weekday: string; ranges: string[] } | null;
}

/** Aviso do fim de ano para o instante `at`, ou null fora da temporada. */
export function holidayNotice(
  hours: BusinessHours,
  at: Date,
  timeZone = TIME_ZONE,
  salesPaused = false,
): HolidayNotice | null {
  const today = dateIn(timeZone, at);
  const tiles = holidayTimeline(hours, today);
  if (!tiles.length) return null;

  const status = getOpenStatus(hours, timeZone, at);
  const pause = tiles.find((t): t is Break => t.kind === 'break');
  const onBreak = !!pause && pause.from <= today;
  const longBreak = !!pause && daysBetween(pause.from, pause.to) >= 6;

  // Aberto ou fechado agora, e até quando. Nas férias a frase delas já diz.
  let nowText = '';
  if (!onBreak) {
    const closeAt = status.currentOrNextRange?.close ?? '';
    // Com pausa de almoço, fechar às 12h não é fechar o dia: diz quando volta.
    const after = hoursOn(hours, today).ranges.find(r => r.open >= closeAt);
    const label = status.nextChangeLabel;
    // Só abre de novo depois das férias: a frase da volta já diz quando.
    const opensAfterBreak = !!pause?.back && !label.includes('hoje') && nextOpenDay(hours, today) === pause.back;
    if (status.isOpen) {
      const back = after ? ` e voltamos às ${shortTime(after.open)}` : '';
      nowText = `Estamos abertos agora até as ${shortTime(closeAt)}${back}.`;
    } else if (label && label !== 'Fechado' && !opensAfterBreak) {
      nowText = `Agora estamos fechados. ${shortTimes(label).replace(/^Abre/, 'Abrimos')}.`;
    } else nowText = 'Agora estamos fechados.';
  }

  // Até quando fica fechada e quando volta.
  let breakText = '';
  if (pause && onBreak) {
    breakText = `${longBreak ? 'Estamos de férias coletivas' : 'A loja está fechada'} até ${when(pause.to, today)}.`;
  } else if (pause) {
    breakText = `${longBreak ? 'Vamos sair de férias coletivas' : 'A loja fecha'} ${span(pause.from, pause.to)}.`;
  }
  const backHours = pause?.back ? hoursOn(hours, pause.back) : null;
  const backText =
    pause?.back && backHours && !backHours.closed
      ? `Voltamos ${pause.back === addDays(today, 1) ? 'amanhã' : `${/^(sábado|domingo)$/.test(weekday(pause.back)) ? 'no' : 'na'} ${weekday(pause.back)}`}, ${dayMonth(pause.back)}, ${hoursText(backHours)}.`
      : '';

  // Pedidos do site: continuam entrando (a não ser que as compras estejam
  // pausadas no painel) e saem no primeiro dia aberto, o mesmo dia que a
  // retirada e a entrega expressa já calculam no checkout.
  let orders = 'Os pedidos pelo site seguem normalmente. Retirada na loja e entrega expressa respeitam esse horário.';
  if (salesPaused) orders = 'As compras pelo site estão pausadas neste período.';
  else if (pause) {
    const back = pause.back ? `a partir de ${when(pause.back, today)}` : 'quando voltarmos';
    orders = `O site continua recebendo pedidos. Os feitos ${onBreak ? 'agora' : 'durante as férias'} saem ${back}.`;
  }

  const days = tiles
    .filter((t): t is Day => t.kind === 'day' && t.special && t.date >= today)
    .map(t => ({
      date: t.date,
      label: cap(when(t.date, today)),
      closed: t.hours.closed,
      hours: t.hours.closed
        ? 'fechado'
        : t.hours.ranges.map(r => `${shortTime(r.open)} às ${shortTime(r.close)}`).join(', '),
    }));

  const back =
    pause?.back && backHours && !backHours.closed
      ? {
          date: pause.back,
          day: Number(pause.back.slice(8, 10)),
          month: MONTH[Number(pause.back.slice(5, 7)) - 1],
          weekday: weekday(pause.back),
          ranges: backHours.ranges.map(r => `${shortTime(r.open)} às ${shortTime(r.close)}`),
        }
      : null;

  return { now: nowText, season: [breakText, backText].filter(Boolean).join(' '), orders, days, back };
}
