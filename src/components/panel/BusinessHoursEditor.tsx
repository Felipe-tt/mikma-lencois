'use client';

import { useState } from 'react';

import { IconAlert, IconCheck, IconClose } from '@/components/ui/Icon';
import {
  WEEKDAYS,
  type WeekdayKey,
  type BusinessHours,
  type DayHours,
  type TimeRange,
} from '@/lib/content/businessHours';
import { useFlash } from '@/lib/hooks/useFlash';

interface Props {
  value: BusinessHours;
  onChange: (next: BusinessHours) => void;
}

/**
 * Editor de horário de funcionamento, modelo Google Business.
 * Cada dia: aberto/fechado + múltiplos intervalos (ex: 07:00–12:00, 13:00–17:00).
 */
export function BusinessHoursEditor({ value, onChange }: Props) {
  const [openDay, setOpenDay] = useState<WeekdayKey | null>(null);
  const [justCopied, flashJustCopied] = useFlash(1800);

  const openDaysCount = WEEKDAYS.filter(({ key }) => !value[key].closed && value[key].ranges.length > 0).length;
  const totalWeeklyMinutes = WEEKDAYS.reduce((sum, { key }) => {
    const day = value[key];
    if (day.closed) return sum;
    return sum + day.ranges.reduce((s, r) => s + Math.max(0, timeDiffMinutes(r.open, r.close)), 0);
  }, 0);
  const totalHoursLabel =
    totalWeeklyMinutes > 0
      ? `${Math.floor(totalWeeklyMinutes / 60)}h${totalWeeklyMinutes % 60 ? String(totalWeeklyMinutes % 60).padStart(2, '0') : ''}`
      : '0h';

  function updateDay(key: WeekdayKey, next: DayHours) {
    onChange({ ...value, [key]: next });
  }

  function toggleClosed(key: WeekdayKey) {
    const day = value[key];
    if (day.closed) {
      // Reabrindo, sugere um intervalo padrão se não tiver nenhum
      updateDay(key, {
        closed: false,
        ranges: day.ranges.length > 0 ? day.ranges : [{ open: '08:00', close: '18:00' }],
      });
    } else {
      updateDay(key, { closed: true, ranges: day.ranges });
    }
  }

  function addRange(key: WeekdayKey) {
    const day = value[key];
    const last = day.ranges[day.ranges.length - 1];
    // Sugere o próximo intervalo começando 1h depois do fim do último
    const suggestedStart = last ? addHour(last.close) : '08:00';
    const suggestedEnd = addHour(suggestedStart, 4);
    updateDay(key, { ...day, ranges: [...day.ranges, { open: suggestedStart, close: suggestedEnd }] });
  }

  function removeRange(key: WeekdayKey, idx: number) {
    const day = value[key];
    updateDay(key, { ...day, ranges: day.ranges.filter((_, i) => i !== idx) });
  }

  function setRange(key: WeekdayKey, idx: number, field: keyof TimeRange, val: string) {
    const day = value[key];
    const ranges = day.ranges.map((r, i) => (i === idx ? { ...r, [field]: val } : r));
    updateDay(key, { ...day, ranges });
  }

  function copyToAll(key: WeekdayKey) {
    const source = value[key];
    const next = { ...value };
    for (const { key: k } of WEEKDAYS) {
      if (k === key) continue;
      next[k] = { closed: source.closed, ranges: source.ranges.map(r => ({ ...r })) };
    }
    onChange(next);
    setOpenDay(null);
    flashCopied();
  }

  function copyToWeekdays(key: WeekdayKey) {
    const source = value[key];
    const next = { ...value };
    for (const k of ['mon', 'tue', 'wed', 'thu', 'fri'] as WeekdayKey[]) {
      if (k === key) continue;
      next[k] = { closed: source.closed, ranges: source.ranges.map(r => ({ ...r })) };
    }
    onChange(next);
    setOpenDay(null);
    flashCopied();
  }

  function flashCopied() {
    flashJustCopied();
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between px-1 pb-1">
        <p className="text-[13px] text-faint sm:text-[12px]">
          <span className="font-semibold text-mid">{openDaysCount}</span>{' '}
          {openDaysCount === 1 ? 'dia aberto' : 'dias abertos'} por semana
          {totalWeeklyMinutes > 0 && (
            <>
              {' '}
              · <span className="font-semibold text-mid">{totalHoursLabel}</span> de funcionamento
            </>
          )}
        </p>
      </div>
      {justCopied && (
        <div className="border flex items-center gap-2 rounded-xl border-green-200 bg-green-50 px-3 py-2 text-[13px] font-medium text-green-700 sm:text-[12px]">
          <IconCheck size={13} strokeWidth={2.5} strokeLinecap="butt" strokeLinejoin="miter" />
          Horário copiado
        </div>
      )}
      {WEEKDAYS.map(({ key, label }) => {
        const day = value[key];
        const hasOverlapOrInvalid = validateDay(day);
        // Um dia aberto por vez: antes os 7 dias vinham com todos os campos
        // e a página de configurações ficava enorme.
        const editing = !day.closed && (openDay === key || !!hasOverlapOrInvalid);

        return (
          <div
            key={key}
            className={`border rounded-2xl transition-colors ${
              day.closed ? 'border-mist bg-paper/40' : 'border-mist bg-white dark:bg-warm'
            }`}
          >
            <div className="flex min-h-14 items-center gap-3 px-3 sm:px-4">
              <button
                type="button"
                role="switch"
                aria-checked={!day.closed}
                aria-label={`${label} aberto`}
                onClick={() => toggleClosed(key)}
                className={`relative flex h-6 w-10 shrink-0 items-center rounded-full transition-colors after:absolute after:-inset-2.5 after:content-[''] ${day.closed ? 'bg-mist' : 'bg-ink'}`}
              >
                <span
                  className={`bg-white mx-0.5 h-5 w-5 rounded-full shadow-sm transition-transform dark:bg-warm ${
                    day.closed ? 'translate-x-0' : 'translate-x-4'
                  }`}
                />
              </button>
              <button
                type="button"
                disabled={day.closed}
                onClick={() => setOpenDay(editing ? null : key)}
                aria-expanded={day.closed ? undefined : editing}
                className="flex min-h-12 min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-default sm:gap-3"
              >
                <span
                  className={`w-[4.25rem] shrink-0 text-[15px] font-semibold sm:w-24 sm:text-[13.5px] ${day.closed ? 'text-faint' : 'text-ink'}`}
                >
                  {label.replace('-feira', '')}
                </span>
                <span
                  className={`tabular-nums min-w-0 flex-1 text-[15px] sm:text-[13px] ${day.closed ? 'text-faint italic' : 'text-mid'}`}
                >
                  {/* Cada faixa inteira numa linha: antes "08:00 às" ficava em
                      cima e "18:00" embaixo. Com duas faixas, quebra entre elas. */}
                  {daySummary(day)
                    .split(/(, | e )/)
                    .map((part, i) =>
                      i % 2 ? (
                        part
                      ) : (
                        <span key={i} className="whitespace-nowrap">
                          {part}
                        </span>
                      ),
                    )}
                </span>
                {!day.closed && (
                  <span className="shrink-0 text-[14px] font-semibold text-clay sm:text-[12px]">
                    {editing ? 'Pronto' : 'Mudar'}
                  </span>
                )}
              </button>
            </div>

            {editing && (
              <div className="border-mist border-t px-3 pt-3 pb-3 sm:px-4">
                <div className="flex flex-col gap-2">
                  {day.ranges.length === 0 && (
                    <span className="text-[13px] text-clay sm:text-[12px]">
                      Nenhum horário definido, adicione um intervalo
                    </span>
                  )}
                  {day.ranges.map((range, idx) => (
                    <div key={idx} className="flex flex-nowrap items-center gap-1.5 sm:gap-2">
                      <input
                        type="time"
                        value={range.open}
                        aria-label={`Abre (${label}${day.ranges.length > 1 ? `, intervalo ${idx + 1}` : ''})`}
                        onChange={e => setRange(key, idx, 'open', e.target.value)}
                        className="border border-mist bg-white tabular-nums max-w-[9rem] min-w-0 flex-1 rounded-xl px-2 py-2.5 text-[15px] focus:border-clay-l/60 focus:ring-2 focus:ring-clay-l/20 focus:outline-none sm:px-2.5 dark:bg-warm"
                      />
                      <span className="shrink-0 text-[13px] text-faint sm:text-[12px]">até</span>
                      <input
                        type="time"
                        value={range.close}
                        aria-label={`Fecha (${label}${day.ranges.length > 1 ? `, intervalo ${idx + 1}` : ''})`}
                        onChange={e => setRange(key, idx, 'close', e.target.value)}
                        className="border border-mist bg-white tabular-nums max-w-[9rem] min-w-0 flex-1 rounded-xl px-2 py-2.5 text-[15px] focus:border-clay-l/60 focus:ring-2 focus:ring-clay-l/20 focus:outline-none sm:px-2.5 dark:bg-warm"
                      />
                      <button
                        type="button"
                        onClick={() => removeRange(key, idx)}
                        className="-mx-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10"
                        aria-label="Remover intervalo"
                      >
                        <IconClose size={13} strokeWidth={2} strokeLinecap="butt" strokeLinejoin="miter" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => addRange(key)}
                    className="-mx-2 min-h-10 self-start rounded-xl px-2 text-[15px] font-semibold whitespace-nowrap text-clay transition-colors hover:bg-clay-l/10 sm:text-[12px]"
                  >
                    {day.ranges.length > 0 ? '+ Adicionar pausa (ex.: almoço)' : '+ Adicionar horário'}
                  </button>
                </div>

                {hasOverlapOrInvalid && (
                  <p className="mt-1 flex items-center gap-1.5 text-[13px] text-red-700 sm:text-[12px]">
                    <IconAlert size={12} />
                    {hasOverlapOrInvalid}
                  </p>
                )}

                {/* Copiar sem menu: dois botões à vista. */}
                <div className="border-mist mt-2 flex flex-wrap gap-2 border-t pt-3">
                  <button
                    type="button"
                    onClick={() => copyToWeekdays(key)}
                    className="border border-mist min-h-10 rounded-full px-3.5 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[12px]"
                  >
                    Usar de segunda a sexta
                  </button>
                  <button
                    type="button"
                    onClick={() => copyToAll(key)}
                    className="border border-mist min-h-10 rounded-full px-3.5 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[12px]"
                  >
                    Usar em todos os dias
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** "08:00" vira "8h" e "07:15" vira "7h15", como se fala. */
function shortHour(hhmm: string): string {
  const [h, m] = hhmm.split(':');
  return `${Number(h)}h${m && m !== '00' ? m : ''}`;
}

/** "8h às 18h" ou "8h às 12h e 13h às 18h", em ordem. Curto para caber ao
 * lado do dia e do "Mudar" no celular ("08:00 às 18:00" passava por cima). */
function daySummary(day: DayHours): string {
  if (day.closed) return 'Fechado';
  if (day.ranges.length === 0) return 'Sem horário';
  const parts = [...day.ranges]
    .sort((a, b) => a.open.localeCompare(b.open))
    .map(r => `${shortHour(r.open)} às ${shortHour(r.close)}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}` : parts[0];
}

/** Soma horas a um horário "HH:mm", devolvendo "HH:mm" (sem passar de 23:59) */
function addHour(time: string, hours = 1): string {
  const [h, m] = time.split(':').map(Number);
  const total = Math.min(23 * 60 + 59, (h || 0) * 60 + (m || 0) + hours * 60);
  const nh = Math.floor(total / 60);
  const nm = total % 60;
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;
}

/** Diferença em minutos entre dois horários "HH:mm" */
function timeDiffMinutes(open: string, close: string): number {
  const [oh, om] = open.split(':').map(Number);
  const [ch, cm] = close.split(':').map(Number);
  return (ch || 0) * 60 + (cm || 0) - ((oh || 0) * 60 + (om || 0));
}

/** Retorna mensagem de erro se houver intervalo inválido (fim antes do início) ou sobreposição entre intervalos do mesmo dia */
function validateDay(day: DayHours): string | null {
  if (day.closed || day.ranges.length === 0) return null;
  for (const r of day.ranges) {
    if (r.open >= r.close) return 'O horário de fim deve ser depois do início';
  }
  const sorted = [...day.ranges].sort((a, b) => a.open.localeCompare(b.open));
  for (let i = 0; i < sorted.length - 1; i++) {
    if (sorted[i].close > sorted[i + 1].open) return 'Os intervalos não podem se sobrepor';
  }
  return null;
}
