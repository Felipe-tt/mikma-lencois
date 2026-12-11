'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { useNow } from '@/lib/hooks/useClientOnly';
import {
  dateIn, getOpenStatus, holidayTimeline, hoursOn, parseBusinessHours, parseHolidayHours, shortTime,
  HOLIDAY_TITLE, type DayHours, type HolidayTile,
} from '@/lib/business-hours';

/**
 * Horário de fim de ano na página inicial (editado no card "Modo Natal" do
 * painel). Fechado, é uma linha só: se a loja está aberta agora, o destaque
 * (férias ou sábado especial) e um mini-mapa da temporada. Aberto, vira uma
 * linha do tempo como mapa de metrô: cada dia é uma estação, os sábados
 * especiais são estrelas, as férias são um trecho de bengala doce e a volta
 * fecha a linha. Tudo depende de hoje, então só aparece depois de montar.
 */

type Day = Extract<HolidayTile, { kind: 'day' }>;
type Break = Extract<HolidayTile, { kind: 'break' }>;

const WEEK = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTH = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const wd = (d: string) => WEEK[new Date(`${d}T12:00:00Z`).getUTCDay()];
const dayNum = (d: string) => Number(d.slice(8, 10));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const rangesText = (h: DayHours) => h.ranges.map(r => `${shortTime(r.open)} às ${shortTime(r.close)}`).join(' e ');
const shortTimes = (s: string) => s.replace(/\b(\d{2}):(\d{2})\b/g, (_, h: string, m: string) => shortTime(`${h}:${m}`));
const breakName = (t: Break) => (daysBetween(t.from, t.to) >= 6 ? 'Férias coletivas' : 'Fechado');

// Régua comum a todas as barrinhas: da primeira abertura ao último fechamento
// da fita, para os dias ficarem comparáveis (sábado curto parece curto).
type Scale = { from: number; to: number };
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
function dayScale(tiles: HolidayTile[]): Scale {
  const ranges = tiles.flatMap(t => (t.kind === 'day' ? t.hours.ranges : []));
  if (!ranges.length) return { from: 0, to: 1440 };
  return { from: Math.min(...ranges.map(r => minutes(r.open))), to: Math.max(...ranges.map(r => minutes(r.close))) };
}
const pct = (t: string, s: Scale) => ((minutes(t) - s.from) / Math.max(1, s.to - s.from)) * 100;

interface Props {
  businessHours: string;
  holidayHours: string;
  timeZone?: string;
  whatsappHref?: string | null;
}

export function FimDeAno({ businessHours, holidayHours, timeZone = 'America/Sao_Paulo', whatsappHref }: Props) {
  const now = useNow();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const track = useRef<HTMLOListElement>(null);

  const holiday = useMemo(() => parseHolidayHours(holidayHours), [holidayHours]);
  const hours = useMemo(() => parseBusinessHours(businessHours, holidayHours), [businessHours, holidayHours]);
  const today = now !== null ? dateIn(timeZone, new Date(now)) : null;
  const tiles = useMemo(() => (today ? holidayTimeline(hours, today) : []), [hours, today]);

  // Antes de montar: o lugar da linha já reservado (sem a página pular).
  if (now === null || !today) return (
    <div aria-hidden="true" className="container-shop pt-6 sm:pt-8">
      <div className="h-[86px] rounded-2xl bg-mist/40 sm:h-[72px]" />
    </div>
  );
  // Passou a volta das férias: some sozinho.
  if (!tiles.length) return null;

  const status = getOpenStatus(hours, timeZone, new Date(now));
  const pause = tiles.find((t): t is Break => t.kind === 'break');
  const special = tiles.find((t): t is Day => t.kind === 'day' && t.special && !t.hours.closed && t.date >= today);
  const onBreak = !!pause && pause.from <= today;
  // Com pausa de almoço, fechar às 11h45 não é fechar o dia: diz quando volta.
  const closeAt = status.currentOrNextRange?.close ?? '';
  const after = hoursOn(hours, today).ranges.find(r => r.open >= closeAt);
  const statusText = status.isOpen
    ? after
      ? `Aberto agora · pausa às ${shortTime(closeAt)}, volta às ${shortTime(after.open)}`
      : `Aberto agora · fecha às ${shortTime(closeAt)}`
    : onBreak || !status.nextChangeLabel || status.nextChangeLabel === 'Fechado'
      ? 'Fechado agora'
      : `Fechado · ${shortTimes(status.nextChangeLabel).replace(/^Abre/, 'abre')}`;
  const headline = pause
    ? onBreak
      ? `Em férias${pause.back ? `, voltamos ${wd(pause.back).toLowerCase()} ${dm(pause.back)}` : ''}`
      : `${breakName(pause)} de ${dm(pause.from)} a ${dm(pause.to)}`
    : special ? `${wd(special.date)} ${dm(special.date)}, ${rangesText(special.hours)}` : '';
  const title = holiday.title.trim() || HOLIDAY_TITLE;
  const scale = dayScale(tiles);
  const scroll = (dir: number) => track.current?.scrollBy({ left: dir * track.current.clientWidth * 0.75, behavior: 'smooth' });

  return (
    <section aria-label={title} className="container-shop fda-root pt-6 sm:pt-8" data-open={open ? '' : undefined}>
      <div className="fda-card relative overflow-hidden rounded-2xl">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(o => !o)}
          className="group relative flex w-full flex-col gap-3 px-4 py-3.5 text-left sm:flex-row sm:items-center sm:gap-6 sm:px-5"
        >
          <span className="flex min-w-0 flex-1 items-center gap-3">
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span aria-hidden="true" className="fda-gold text-[13px] leading-none">✦</span>
                <span className="font-display text-[17px] leading-tight text-ink sm:text-[18px]">{title}</span>
              </span>
              <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12.5px]">
                <span className="flex items-center gap-1.5 text-mid">
                  <span aria-hidden="true" className={`fda-dot relative h-1.5 w-1.5 shrink-0 rounded-full ${status.isOpen ? 'bg-green-600' : 'bg-faint'}`} data-on={status.isOpen ? '' : undefined} />
                  {statusText}
                </span>
                {headline && <span className="font-medium text-clay">{headline}</span>}
              </span>
            </span>
            <Chevron className="shrink-0 sm:hidden" />
          </span>

          {/* Mini-mapa da temporada: dá para ver o formato sem abrir. */}
          <MiniMapa tiles={tiles} today={today} />

          <span className="hidden shrink-0 items-center gap-1.5 text-[11px] font-semibold tracking-[0.14em] text-faint uppercase transition-colors group-hover:text-ink sm:flex">
            {open ? 'Fechar' : 'Ver os dias'}
            <Chevron />
          </span>
        </button>

        <div id={panelId} className="fda-panel" inert={!open}>
          <div className="min-h-0 overflow-hidden">
            <div className="relative pb-4 sm:pb-5">
              <ol ref={track} tabIndex={0} aria-label="Dias e horários" className="scrollbar-none flex overflow-x-auto px-2 pt-3 pb-2 focus-visible:ring-2 focus-visible:ring-clay/40 focus-visible:outline-none sm:px-3">
                {tiles.map((t, i) => (
                  <li key={t.kind === 'day' ? t.date : `f${t.from}`} className="shrink-0" style={{ '--i': Math.min(i, 14) } as React.CSSProperties}>
                    {t.kind === 'day'
                      ? <Estacao tile={t} today={today} first={i === 0} last={i === tiles.length - 1} back={tiles[i - 1]?.kind === 'break'} scale={scale} />
                      : <Trecho tile={t} today={today} first={i === 0} last={i === tiles.length - 1} />}
                  </li>
                ))}
              </ol>
              {tiles.length > 5 && (
                <>
                  <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => scroll(-1)}
                    className="fda-seta absolute top-[52px] left-2 hidden h-8 w-8 items-center justify-center rounded-full text-mid transition-colors hover:text-ink sm:flex">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
                  </button>
                  <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => scroll(1)}
                    className="fda-seta absolute top-[52px] right-2 hidden h-8 w-8 items-center justify-center rounded-full text-mid transition-colors hover:text-ink sm:flex">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
                  </button>
                </>
              )}

              <div className="mx-4 mt-2 flex flex-col gap-3 border-t border-mist/70 pt-4 sm:mx-5 sm:flex-row sm:items-center sm:justify-between">
                <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-faint" aria-hidden="true">
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full border-[1.5px] border-ink/60" />Normal</span>
                  <span className="flex items-center gap-1.5"><span className="fda-gold text-[11px] leading-none">✦</span>Horário especial</span>
                  <span className="flex items-center gap-1.5"><span className="fda-bengala h-1.5 w-5 rounded-full" />Fechado</span>
                </p>
                {whatsappHref ? (
                  <a href={whatsappHref} target="_blank" rel="noopener noreferrer"
                    className="group/wa inline-flex items-center gap-2 self-start text-[12.5px] text-mid transition-colors hover:text-ink sm:self-auto">
                    <span>{holiday.note.trim() || 'Não dá para vir nesses horários?'}</span>
                    <span className="font-semibold whitespace-nowrap text-ink underline decoration-clay/50 decoration-2 underline-offset-4 group-hover/wa:decoration-clay">Combinar outro</span>
                  </a>
                ) : holiday.note.trim() && <p className="text-[12.5px] text-mid">{holiday.note.trim()}</p>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Chevron({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`fda-chevron text-faint ${className}`}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

/** Formato da temporada em miniatura: um ponto por dia, as férias como trecho listrado. */
function MiniMapa({ tiles, today }: { tiles: HolidayTile[]; today: string }) {
  return (
    <span aria-hidden="true" className="relative flex h-4 w-full items-center sm:w-[min(38%,320px)] sm:shrink-0">
      <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-mist" />
      {tiles.map(t => t.kind === 'day' ? (
        <span key={t.date} className="relative flex flex-1 justify-center">
          <span className={`block rounded-full ${
            t.date === today ? 'h-2 w-2 bg-clay ring-[3px] ring-clay/20'
              : t.special && !t.hours.closed ? 'fda-gold-bg h-1.5 w-1.5'
                : t.hours.closed ? 'h-1 w-1 bg-faint/40'
                  : 'h-1.5 w-1.5 bg-ink/45'
          }`} />
        </span>
      ) : (
        <span key={t.from} className="relative flex items-center px-0.5" style={{ flex: daysBetween(t.from, t.to) + 1 }}>
          <span className="fda-bengala block h-1.5 w-full rounded-full" />
          {t.from <= today && today <= t.to && (
            <span className="absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-clay ring-[3px] ring-clay/25"
              style={{ left: `${((daysBetween(t.from, today) + 0.5) / (daysBetween(t.from, t.to) + 1)) * 100}%` }} />
          )}
        </span>
      ))}
    </span>
  );
}

/** Um dia: nome, número, a estação na linha e o horário embaixo. */
function Estacao({ tile, today, first, last, back, scale }: { tile: Day; today: string; first: boolean; last: boolean; back: boolean; scale: Scale }) {
  const isToday = tile.date === today;
  const closed = tile.hours.closed;
  const star = tile.special && !closed;
  const monthStart = first || tile.date.endsWith('-01');
  return (
    <div className={`flex w-[80px] flex-col items-center text-center sm:w-[86px] ${closed && !isToday ? 'opacity-60' : ''}`}>
      <span className={`h-4 text-[10px] font-semibold tracking-[0.12em] uppercase ${isToday || back ? 'text-clay' : 'text-faint'}`}>
        {isToday ? 'Hoje' : back ? 'Volta' : wd(tile.date)}
      </span>
      <span className="mt-0.5 flex items-baseline gap-0.5">
        <span className={`font-display text-[24px] leading-none ${back ? 'text-clay' : 'text-ink'}`}>{dayNum(tile.date)}</span>
        {monthStart && <span className="text-[10px] text-faint">{MONTH[Number(tile.date.slice(5, 7)) - 1]}</span>}
      </span>

      {/* Trilho e estação */}
      <span className="relative mt-2.5 flex h-5 w-full items-center justify-center">
        <span className={`fda-trilho absolute top-1/2 h-[2px] -translate-y-1/2 bg-ink/15 ${first ? 'left-1/2' : 'left-0'} ${last ? 'right-1/2' : 'right-0'}`} />
        <span className="fda-no relative flex items-center justify-center">
          {isToday ? (
            <span className="fda-hoje relative block h-3 w-3 rounded-full bg-clay ring-4 ring-clay/15" />
          ) : star ? (
            <span className="fda-gold fda-estrela text-[17px] leading-none">✦</span>
          ) : back ? (
            <span className="bg-paper block h-3.5 w-3.5 rounded-full border-[3px] border-clay" />
          ) : closed ? (
            <span className="block h-2 w-2 rounded-full bg-faint/50" />
          ) : (
            <span className="bg-paper block h-2.5 w-2.5 rounded-full border-2 border-ink/60" />
          )}
        </span>
      </span>

      {/* Horário como uma barrinha do dia: cada trecho aberto é um traço e a
          pausa do almoço fica como um vão. Embaixo, só de que hora a que hora. */}
      <span className="mt-2.5 flex min-h-[26px] flex-col items-center gap-1.5">
        {closed ? (
          <span className="text-[10.5px] text-faint">Fechado</span>
        ) : (
          <>
            <span aria-hidden="true" className="relative block h-[5px] w-14 rounded-full bg-ink/[0.07]">
              {tile.hours.ranges.map(r => (
                <span key={r.open} className={`absolute inset-y-0 rounded-full ${star ? 'fda-gold-bg' : 'bg-ink/45'}`}
                  style={{ left: `${pct(r.open, scale)}%`, right: `${100 - pct(r.close, scale)}%` }} />
              ))}
            </span>
            <span className={`tabular-nums text-[10.5px] leading-none whitespace-nowrap sm:text-[11px] ${star ? 'fda-gold font-semibold' : 'text-mid'}`}>
              {shortTime(tile.hours.ranges[0].open)}
              <span className="mx-[3px] font-normal text-faint">–</span>
              {shortTime(tile.hours.ranges[tile.hours.ranges.length - 1].close)}
            </span>
            <span className="sr-only">{rangesText(tile.hours)}</span>
          </>
        )}
      </span>
      {star && <span className="sr-only">, horário especial</span>}
    </div>
  );
}

/** As férias: um trecho de bengala doce na linha, com a régua de quanto já passou. */
function Trecho({ tile, today, first, last }: { tile: Break; today: string; first: boolean; last: boolean }) {
  const n = daysBetween(tile.from, tile.to) + 1;
  const inside = tile.from <= today && today <= tile.to;
  const done = inside ? (daysBetween(tile.from, today) + 0.5) / n : 0;
  return (
    <div className="flex flex-col px-1.5" style={{ width: `${Math.min(300, Math.max(190, n * 15))}px` }}>
      <span className="flex h-4 items-center justify-between gap-2 text-[10px] font-semibold tracking-[0.12em] uppercase">
        <span className="text-clay">{breakName(tile)}</span>
        <span className="text-faint">{n} dias</span>
      </span>
      <span className="font-display mt-0.5 text-[22px] leading-none whitespace-nowrap text-ink">
        {dm(tile.from)} <span className="text-[15px] text-faint">a</span> {dm(tile.to)}
      </span>

      <span className="relative mt-2.5 flex h-5 w-full items-center">
        <span className={`fda-trilho absolute top-1/2 h-[2px] -translate-y-1/2 bg-ink/15 ${first ? 'left-2' : '-left-1.5'} ${last ? 'right-2' : '-right-1.5'}`} />
        <span className="fda-no fda-bengala relative block h-2.5 w-full rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.06)]" />
        {inside && (
          <span className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${done * 100}%` }}>
            <span className="fda-hoje relative block h-3.5 w-3.5 rounded-full border-[3px] border-paper bg-clay shadow-sm" />
          </span>
        )}
      </span>

      <span className="mt-2 text-[10.5px] leading-tight text-mid">
        {inside ? <>Hoje é o dia {daysBetween(tile.from, today) + 1} de {n}</> : <>Loja fechada nesses dias</>}
      </span>
    </div>
  );
}
