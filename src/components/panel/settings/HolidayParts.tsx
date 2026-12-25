'use client';

import type { Dispatch, SetStateAction } from 'react';

import { IconClose } from '@/components/ui/Icon';
import { shortTime, weekdayOf, type DayHours, type TimeRange } from '@/lib/content/businessHours';

// Partes do editor de horário de fim de ano (HolidayHoursEditor.tsx).

export const WEEK_HEAD = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
export const WEEK = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const MONTHS = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
export const monthOf = (d: string) => d.slice(0, 7);
export const sameHours = (a: DayHours, b: DayHours) => JSON.stringify(a) === JSON.stringify(b);
export const rangesText = (h: DayHours) =>
  h.closed ? 'Fechado' : h.ranges.map(r => `${shortTime(r.open)} às ${shortTime(r.close)}`).join(' e ');

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

function rangesError(ranges: TimeRange[]): string {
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

// Fundo e borda do dia no calendário: escolhido, fechado, especial ou normal.
function cellTone(sel: boolean, special: boolean, closed: boolean, ink: string): string {
  if (sel) return 'border-ink bg-ink text-paper';
  if (special && closed) return `fda-pausa border-clay/30 ${ink}`;
  if (special) return `border-clay/40 bg-clay/[0.07] ${ink}`;
  return `border-transparent hover:border-mist hover:bg-paper ${ink}`;
}

function timeTone(sel: boolean, special: boolean): string {
  if (sel) return 'text-paper/80';
  return special ? 'text-clay' : 'text-faint';
}

/** Um dia do calendário: número, hora de abrir e a marcação. */
export function HolidayDayCell({
  d,
  hours: r,
  selected: sel,
  isAnchor,
  today,
  onTap,
}: {
  d: string;
  hours: DayHours & { special: boolean };
  selected: boolean;
  isAnchor: boolean;
  today: string;
  onTap: () => void;
}) {
  const closed = r.closed || !r.ranges.length;
  const past = d < today;
  const ink = past ? 'text-faint' : 'text-ink';
  const label = `${WEEK[weekdayOf(d)]} ${dm(d)}: ${rangesText({ closed, ranges: r.ranges })}${r.special ? ' (marcado)' : ''}`;
  return (
    <button
      type="button"
      aria-pressed={sel}
      onClick={onTap}
      className={`border relative flex min-h-[52px] flex-col items-center justify-start overflow-hidden rounded-lg pt-1.5 pb-1 transition-[background-color,border-color,transform] duration-150 active:scale-95 sm:min-h-[60px] ${cellTone(sel, r.special, closed, ink)} ${isAnchor ? 'ring-2 ring-clay ring-offset-1' : ''}`}
    >
      <span className="sr-only">{label}</span>
      <span
        aria-hidden="true"
        className={`tabular-nums text-[15px] leading-none font-semibold sm:text-[14px] ${d === today && !sel ? 'text-clay underline decoration-2 underline-offset-4' : ''}`}
      >
        {Number(d.slice(8, 10))}
      </span>
      <span
        aria-hidden="true"
        className={`tabular-nums mt-1 px-0.5 text-[13px] leading-tight font-medium sm:text-[12px] ${timeTone(sel, r.special)}`}
      >
        {closed && r.special && <span className="hidden sm:inline">Fechado</span>}
        {!closed && shortTime(r.ranges[0].open)}
        {!closed && r.special && r.ranges.length > 1 && <span className="hidden sm:inline">+</span>}
      </span>
    </button>
  );
}

/** Horários (até três) do horário especial dos dias escolhidos. */
export function HolidayDraftEditor({
  draft,
  setDraft,
  selectedCount,
  onUse,
}: {
  draft: TimeRange[];
  setDraft: Dispatch<SetStateAction<TimeRange[] | null>>;
  selectedCount: number;
  onUse: (ranges: TimeRange[]) => void;
}) {
  const draftError = rangesError(draft);
  return (
    <div className="mt-2.5 flex flex-col gap-2">
      {draft.map((r, i) => (
        <div key={i} className="flex items-center gap-1.5 sm:gap-2">
          <input
            type="time"
            value={r.open}
            aria-label={`Abre${draft.length > 1 ? ` (horário ${i + 1})` : ''}`}
            onChange={e => setDraft(dr => dr!.map((x, j) => (j === i ? { ...x, open: e.target.value } : x)))}
            className="border-mist border bg-white tabular-nums min-w-0 flex-1 rounded-xl px-2.5 py-2.5 text-[15px] sm:max-w-[9rem] dark:bg-warm"
          />
          <span className="text-[13px] text-faint sm:text-[12px]">até</span>
          <input
            type="time"
            value={r.close}
            aria-label={`Fecha${draft.length > 1 ? ` (horário ${i + 1})` : ''}`}
            onChange={e => setDraft(dr => dr!.map((x, j) => (j === i ? { ...x, close: e.target.value } : x)))}
            className="border-mist border bg-white tabular-nums min-w-0 flex-1 rounded-xl px-2.5 py-2.5 text-[15px] sm:max-w-[9rem] dark:bg-warm"
          />
          {draft.length > 1 && (
            <button
              type="button"
              aria-label="Tirar esse horário"
              onClick={() => setDraft(dr => dr!.filter((_, j) => j !== i))}
              className="-mr-1 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:text-red-600"
            >
              <IconClose size={13} strokeWidth={2} strokeLinecap="butt" strokeLinejoin="miter" />
            </button>
          )}
        </div>
      ))}
      {draft.length < 3 && (
        <button
          type="button"
          onClick={() => setDraft(dr => [...dr!, { open: '13:00', close: '18:00' }])}
          className="min-h-9 self-start text-[15px] font-semibold text-clay transition-colors hover:text-ink sm:text-[12px]"
        >
          + Adicionar pausa (ex.: almoço)
        </button>
      )}
      {draftError && <p className="text-[15px] text-red-700 sm:text-[12px]">{draftError}</p>}
      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          disabled={!!draftError}
          onClick={() => onUse([...draft].sort((a, b) => a.open.localeCompare(b.open)))}
          className="h-10 rounded-full bg-ink px-4 text-[15px] font-semibold text-paper transition-opacity hover:opacity-90 disabled:opacity-40 sm:text-[13px]"
        >
          Usar {selectedCount === 1 ? 'nesse dia' : `nos ${selectedCount} dias`}
        </button>
        <button
          type="button"
          onClick={() => setDraft(null)}
          className="h-10 px-2 text-[15px] font-medium text-faint transition-colors hover:text-ink sm:text-[13px]"
        >
          Voltar
        </button>
      </div>
    </div>
  );
}
