'use client';

import { useState } from 'react';
import {
  WEEKDAYS, type WeekdayKey, type BusinessHours, type DayHours, type TimeRange,
} from '@/lib/business-hours';
import { IconAlert } from '@/components/ui/Icon';

interface Props {
  value: BusinessHours;
  onChange: (next: BusinessHours) => void;
}

/**
 * Editor de horário de funcionamento, modelo Google Business.
 * Cada dia: aberto/fechado + múltiplos intervalos (ex: 07:00–12:00, 13:00–17:00).
 */
export function BusinessHoursEditor({ value, onChange }: Props) {
  const [copyMenuOpen, setCopyMenuOpen] = useState<WeekdayKey | null>(null);
  const [justCopied, setJustCopied] = useState(false);

  const openDaysCount = WEEKDAYS.filter(({ key }) => !value[key].closed && value[key].ranges.length > 0).length;
  const totalWeeklyMinutes = WEEKDAYS.reduce((sum, { key }) => {
    const day = value[key];
    if (day.closed) return sum;
    return sum + day.ranges.reduce((s, r) => s + Math.max(0, timeDiffMinutes(r.open, r.close)), 0);
  }, 0);
  const totalHoursLabel = totalWeeklyMinutes > 0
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
    const ranges = day.ranges.map((r, i) => i === idx ? { ...r, [field]: val } : r);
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
    setCopyMenuOpen(null);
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
    setCopyMenuOpen(null);
    flashCopied();
  }

  function flashCopied() {
    setJustCopied(true);
    setTimeout(() => setJustCopied(false), 1800);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between px-1 pb-1">
        <p className="text-[11px] text-faint">
          <span className="font-semibold text-mid">{openDaysCount}</span> {openDaysCount === 1 ? 'dia aberto' : 'dias abertos'} por semana
          {totalWeeklyMinutes > 0 && <> · <span className="font-semibold text-mid">{totalHoursLabel}</span> de funcionamento</>}
        </p>
      </div>
      {justCopied && (
        <div className="border flex items-center gap-2 rounded-xl border-green-200 bg-green-50 px-3 py-2 text-[12px] font-medium text-green-700">
          <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
          Horário copiado
        </div>
      )}
      {WEEKDAYS.map(({ key, label }) => {
        const day = value[key];
        const hasOverlapOrInvalid = validateDay(day);

        return (
          <div
            key={key}
            className={`border transition-colors ${
              day.closed ? 'border-mist bg-paper/40' : 'border-mist bg-white dark:bg-warm'
            }`}
          >
            <div className="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:px-4">
              {/* Dia + toggle */}
              <button
                type="button"
                onClick={() => toggleClosed(key)}
                className="group flex shrink-0 items-center gap-2.5 text-left sm:w-[148px]"
              >
                <span
                  className={`flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    day.closed ? 'bg-mist' : 'bg-ink'
                  }`}
                >
                  <span
                    className={`bg-white mx-0.5 h-4 w-4 rounded-full shadow-sm transition-transform dark:bg-warm ${
                      day.closed ? 'translate-x-0' : 'translate-x-4'
                    }`}
                  />
                </span>
                <span className={`text-[13px] font-semibold ${day.closed ? 'text-faint' : 'text-ink'}`}>
                  {label}
                </span>
              </button>

              {/* Intervalos ou "Fechado" */}
              <div className="min-w-0 flex-1">
                {day.closed ? (
                  <span className="text-[12px] text-faint italic">Fechado</span>
                ) : (
                  <div className="flex flex-col gap-2">
                    {day.ranges.length === 0 && (
                      <span className="text-[11px] text-clay">Nenhum horário definido, adicione um intervalo</span>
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
                        <span className="shrink-0 text-[11px] text-faint">até</span>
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
                          <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
                        </button>
                      </div>
                    ))}
                    {/* Fora da linha dos horários: dentro dela os campos
                        ficavam estreitos demais e cortavam a hora. */}
                    {day.ranges.length > 0 && (
                      <button
                        type="button"
                        onClick={() => addRange(key)}
                        className="-mx-2 min-h-10 self-start rounded-xl px-2 text-[12px] font-semibold whitespace-nowrap text-clay transition-colors hover:bg-clay-l/10"
                        title="Adicionar outro intervalo (ex: pausa de almoço)"
                      >
                        + Adicionar pausa (ex.: almoço)
                      </button>
                    )}
                    {day.ranges.length === 0 && (
                      <button
                        type="button"
                        onClick={() => addRange(key)}
                        className="inline-flex min-h-10 items-center gap-1 self-start text-[11px] font-semibold text-clay transition-colors hover:text-ink"
                      >
                        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14"/></svg>
                        Adicionar horário
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Menu copiar */}
              <div className="relative shrink-0 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setCopyMenuOpen(copyMenuOpen === key ? null : key)}
                  className="-mx-2 flex min-h-10 items-center rounded-xl px-2 text-[12px] font-semibold whitespace-nowrap text-clay transition-colors hover:bg-paper hover:text-clay-d"
                  aria-label={`Copiar p/ outros dias: horário de ${label}`}
                  aria-expanded={copyMenuOpen === key}
                >
                  Copiar p/ outros dias
                </button>
                {copyMenuOpen === key && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setCopyMenuOpen(null)} />
                    <div className="bg-white border border-mist absolute top-10 left-0 z-20 w-52 rounded-xl py-1 shadow-lg sm:right-0 sm:left-auto dark:bg-warm">
                      <button
                        type="button"
                        onClick={() => copyToAll(key)}
                        className="w-full px-3.5 py-2.5 text-left text-[12px] text-ink transition-colors hover:bg-paper"
                      >
                        Copiar para todos os dias
                      </button>
                      <button
                        type="button"
                        onClick={() => copyToWeekdays(key)}
                        className="w-full px-3.5 py-2.5 text-left text-[12px] text-ink transition-colors hover:bg-paper"
                      >
                        Copiar para dias úteis (seg–sex)
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>

            {hasOverlapOrInvalid && (
              <div className="-mt-1 px-4 pb-3">
                <p className="flex items-center gap-1.5 text-[11px] text-red-700">
                  <IconAlert size={12} />
                  {hasOverlapOrInvalid}
                </p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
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
  return ((ch || 0) * 60 + (cm || 0)) - ((oh || 0) * 60 + (om || 0));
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
