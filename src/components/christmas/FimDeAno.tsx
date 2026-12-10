'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { useNow } from '@/lib/hooks/useClientOnly';
import {
  dateIn, getOpenStatus, holidayTimeline, parseBusinessHours, parseHolidayHours, shortTime,
  HOLIDAY_TITLE, type DayHours, type HolidayTile,
} from '@/lib/business-hours';

/**
 * Horário de fim de ano na página inicial (editado no card "Modo Natal" do
 * painel). Fechado é uma linha só: o calendarinho com o dia de hoje, se a
 * loja está aberta agora e o próximo destaque (as férias, um sábado
 * especial). Aberto, mostra os dias até a volta numa fita que rola de lado.
 * Tudo depende de hoje, então só aparece depois de montar no navegador.
 */

const WEEK = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTH = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const wd = (d: string) => WEEK[new Date(`${d}T12:00:00Z`).getUTCDay()];
const dayNum = (d: string) => Number(d.slice(8, 10));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const rangesText = (h: DayHours) => h.ranges.map(r => `${shortTime(r.open)} às ${shortTime(r.close)}`).join(' e ');
const shortTimes = (s: string) => s.replace(/\b(\d{2}):(\d{2})\b/g, (_, h: string, m: string) => shortTime(`${h}:${m}`));
const breakName = (t: Extract<HolidayTile, { kind: 'break' }>) => daysBetween(t.from, t.to) >= 6 ? 'Férias coletivas' : 'Fechado';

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
  const strip = useRef<HTMLOListElement>(null);

  const holiday = useMemo(() => parseHolidayHours(holidayHours), [holidayHours]);
  const hours = useMemo(() => parseBusinessHours(businessHours, holidayHours), [businessHours, holidayHours]);
  const today = now !== null ? dateIn(timeZone, new Date(now)) : null;
  const tiles = useMemo(() => (today ? holidayTimeline(hours, today) : []), [hours, today]);

  // Antes de montar: o lugar da linha já reservado (sem a página pular).
  if (now === null || !today) return (
    <div aria-hidden="true" className="container-shop pt-6 sm:pt-8">
      <div className="border-mist border h-[70px] rounded-2xl bg-white/40 dark:bg-warm/30" />
    </div>
  );
  // Passou a volta das férias: some sozinho.
  if (!tiles.length) return null;

  const status = getOpenStatus(hours, timeZone, new Date(now));
  const statusText = status.isOpen
    ? `Aberto agora · fecha às ${shortTime(status.currentOrNextRange?.close ?? '')}`
    : `Fechado agora${status.nextChangeLabel && status.nextChangeLabel !== 'Fechado' ? ` · ${shortTimes(status.nextChangeLabel).replace(/^Abre/, 'abre')}` : ''}`;

  // O que mais importa saber: as férias, ou o próximo dia com horário especial.
  const pause = tiles.find((t): t is Extract<HolidayTile, { kind: 'break' }> => t.kind === 'break');
  const special = tiles.find((t): t is Extract<HolidayTile, { kind: 'day' }> => t.kind === 'day' && t.special && t.date >= today);
  const headline = pause
    ? pause.from <= today
      ? `Em férias${pause.back ? `, voltamos ${wd(pause.back).toLowerCase()} ${dm(pause.back)}` : ''}`
      : `${breakName(pause)} de ${dm(pause.from)} a ${dm(pause.to)}`
    : special
      ? `${wd(special.date)} ${dm(special.date)}: ${special.hours.closed ? 'fechado' : rangesText(special.hours)}`
      : '';

  // Nas férias a volta já está no destaque: o status fica curto.
  const onBreak = !!pause && pause.from <= today;
  const title = holiday.title.trim() || HOLIDAY_TITLE;
  const scroll = (dir: number) => strip.current?.scrollBy({ left: dir * strip.current.clientWidth * 0.8, behavior: 'smooth' });

  return (
    <section aria-label={title} className="container-shop fda-root pt-6 sm:pt-8" data-open={open ? '' : undefined}>
      <div className="border-mist border relative overflow-hidden rounded-2xl bg-white/70 dark:bg-warm/60">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(o => !o)}
          className="flex w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-paper/60 sm:gap-4 sm:px-5"
        >
          {/* Folhinha de calendário com o dia de hoje. */}
          {/* Ícone de calendário, sem data: o dia de hoje ali parecia uma data do evento. */}
          <span aria-hidden="true" className="fda-folha flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-clay/10 text-clay">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
              <path d="M3.5 9.5h17M8 3v4M16 3v4" />
              <path d="M12 12.2l.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2-1.45-1.4 2-.3z" fill="currentColor" stroke="none" />
            </svg>
          </span>

          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="text-[13px] font-semibold text-ink">{title}</span>
              {headline && <span className="hidden truncate text-[12.5px] text-clay sm:inline">{headline}</span>}
            </span>
            <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-mid">
              <span aria-hidden="true" className={`fda-dot relative h-1.5 w-1.5 shrink-0 rounded-full ${status.isOpen ? 'bg-green-600' : 'bg-faint'}`} data-on={status.isOpen ? '' : undefined} />
              <span className="truncate">{onBreak && !status.isOpen ? 'Fechado agora' : statusText}</span>
            </span>
            {headline && <span className="mt-0.5 block truncate text-[12px] font-medium text-clay sm:hidden">{headline}</span>}
          </span>

          <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-semibold tracking-[0.12em] text-faint uppercase">
            <span className="hidden sm:inline">{open ? 'Fechar' : 'Ver dias'}</span>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="fda-chevron">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </span>
        </button>

        <div id={panelId} className="fda-panel" inert={!open}>
          <div className="min-h-0 overflow-hidden">
            <div className="border-mist relative border-t pt-4 pb-4 sm:pb-5">
              <ol ref={strip} tabIndex={0} aria-label="Dias e horários" className="scrollbar-none flex snap-x snap-mandatory scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 focus-visible:ring-2 focus-visible:ring-clay/40 focus-visible:outline-none sm:scroll-px-5 sm:gap-2.5 sm:px-5">
                {tiles.map((t, i) => (
                  <li key={t.kind === 'day' ? t.date : `f${t.from}`} className="fda-tile snap-start" style={{ '--i': Math.min(i, 12) } as React.CSSProperties}>
                    {t.kind === 'day' ? <Dia tile={t} today={today} first={i === 0} /> : <Pausa tile={t} today={today} />}
                  </li>
                ))}
              </ol>
              {tiles.length > 4 && (
                <div className="pointer-events-none absolute inset-y-4 right-0 hidden w-24 items-center justify-end bg-gradient-to-l from-white/90 to-transparent pr-2 sm:flex dark:from-warm/90">
                  <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => scroll(1)}
                    className="border-mist border bg-white pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full text-mid shadow-sm transition-colors hover:text-ink dark:bg-paper">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
                  </button>
                </div>
              )}

              {(holiday.note.trim() || whatsappHref) && (
                <div className="mt-4 flex flex-col gap-3 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                  <p className="text-[12.5px] leading-relaxed text-pretty text-mid">
                    {holiday.note.trim() || 'Não consegue vir nesses horários? Fale com a gente que a gente combina.'}
                  </p>
                  {whatsappHref && (
                    <a href={whatsappHref} target="_blank" rel="noopener noreferrer"
                      className="border-mist border inline-flex h-10 shrink-0 items-center justify-center gap-2 self-start rounded-full px-4 text-[12.5px] font-semibold text-ink transition-colors hover:border-ink sm:self-auto">
                      Combinar outro horário
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Dia({ tile, today, first }: { tile: Extract<HolidayTile, { kind: 'day' }>; today: string; first: boolean }) {
  const isToday = tile.date === today;
  const past = tile.date < today;
  const closed = tile.hours.closed;
  const monthStart = first || tile.date.endsWith('-01');
  return (
    <div
      className={`border relative flex h-full w-[100px] flex-col rounded-xl px-2.5 pt-2 pb-2.5 sm:w-[104px] ${
        isToday ? 'bg-white border-ink shadow-[0_6px_18px_-10px_rgb(0_0_0/0.35)] dark:bg-paper'
          : tile.special && !closed ? 'border-clay/35 bg-clay/[0.06]'
            : 'border-mist bg-white/60 dark:bg-paper/40'
      } ${past ? 'opacity-50' : ''}`}
    >
      <span className="flex items-center justify-between text-[10px] font-semibold tracking-[0.1em] uppercase">
        <span className={isToday ? 'text-ink' : 'text-faint'}>{isToday ? 'Hoje' : wd(tile.date)}</span>
        {tile.special && !closed && <span className="fda-estrela text-clay"><span aria-hidden="true">✦</span><span className="sr-only">horário especial</span></span>}
      </span>
      <span className="mt-0.5 flex items-baseline gap-1">
        <span className={`font-display text-[26px] leading-none ${closed ? 'text-faint' : 'text-ink'}`}>{dayNum(tile.date)}</span>
        {monthStart && <span className="text-[10px] text-faint">{MONTH[Number(tile.date.slice(5, 7)) - 1]}</span>}
      </span>
      <span className="tabular-nums mt-2 flex flex-col gap-0.5 text-[11px] leading-tight">
        {closed
          ? <span className="text-faint">Fechado</span>
          : tile.hours.ranges.map(r => (
            <span key={r.open} className={tile.special ? 'font-medium text-clay' : 'text-mid'}>
              {shortTime(r.open)}–{shortTime(r.close)}
            </span>
          ))}
      </span>
      {isToday && <span className="sr-only">, hoje</span>}
    </div>
  );
}

function Pausa({ tile, today }: { tile: Extract<HolidayTile, { kind: 'break' }>; today: string }) {
  const n = daysBetween(tile.from, tile.to) + 1;
  const now = tile.from <= today && today <= tile.to;
  const left = now ? daysBetween(today, tile.back ?? tile.to) : 0;
  return (
    <div className="border fda-pausa relative flex h-full w-[200px] flex-col justify-between overflow-hidden rounded-xl border-clay/30 px-3.5 pt-2 pb-2.5 sm:w-[228px]">
      <span className="flex items-center justify-between text-[10px] font-semibold tracking-[0.1em] text-clay uppercase">
        <span>{breakName(tile)}</span>
        <span className="text-faint">{n} dias</span>
      </span>
      <span className="font-display mt-0.5 text-[22px] leading-none text-ink">
        {dm(tile.from)} <span className="text-faint">a</span> {dm(tile.to)}
      </span>
      {/* Régua das férias: hoje marcado quando estamos nelas. */}
      <span aria-hidden="true" className="relative mt-2.5 block h-1 rounded-full bg-clay/15">
        {now && <span className="absolute inset-y-0 left-0 rounded-full bg-clay" style={{ width: `${Math.max(4, ((daysBetween(tile.from, today) + 1) / n) * 100)}%` }} />}
      </span>
      <span className="mt-2 text-[11px] text-mid">
        {tile.back
          ? now
            ? <>Voltamos {left === 1 ? 'amanhã' : `em ${left} dias`}, <b className="font-semibold text-ink">{wd(tile.back).toLowerCase()} {dm(tile.back)}</b></>
            : <>Voltamos <b className="font-semibold text-ink">{wd(tile.back).toLowerCase()} {dm(tile.back)}</b></>
          : 'Loja fechada nesses dias'}
      </span>
    </div>
  );
}
