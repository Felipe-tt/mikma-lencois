'use client';

import { useMemo, useState } from 'react';

import { F, TA, Toggle } from '@/components/painel/settings/SettingsFields';
import {
  addDays,
  dateIn,
  hoursOn,
  parseBusinessHours,
  parseHolidayHours,
  serializeHolidayHours,
  shortTime,
  weekdayOf,
  HOLIDAY_TITLE,
  type DayHours,
  type HolidayHours,
  type TimeRange,
} from '@/lib/content/businessHours';

/**
 * Horário de fim de ano (card "Modo Natal" do painel). Um calendário do mês:
 * toca nos dias (um por um, ou o primeiro e o último de um período) e diz
 * como ficam: fechado, horário especial ou o normal de volta. A lista embaixo
 * resume o que está marcado. Salva junto com o resto das configurações.
 */

const WEEK_HEAD = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const WEEK = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTHS = [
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

const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const monthOf = (d: string) => d.slice(0, 7);
const sameHours = (a: DayHours, b: DayHours) => JSON.stringify(a) === JSON.stringify(b);
const rangesText = (h: DayHours) =>
  h.closed ? 'Fechado' : h.ranges.map(r => `${shortTime(r.open)} às ${shortTime(r.close)}`).join(' e ');

function shiftMonth(month: string, n: number): string {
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

interface Props {
  value: string;
  onChange: (json: string) => void;
  /** Horário da semana (para mostrar o "normal" de cada dia). */
  businessHours: string;
  timeZone?: string;
}

export function HolidayHoursEditor({ value, onChange, businessHours, timeZone }: Props) {
  const h = useMemo(() => parseHolidayHours(value), [value]);
  const week = useMemo(() => parseBusinessHours(businessHours), [businessHours]);
  const today = useMemo(() => dateIn(timeZone), [timeZone]);
  const firstMarked = Object.keys(h.days)
    .sort()
    .find(d => d >= today);
  const [month, setMonth] = useState(() => monthOf(firstMarked ?? today));
  const [selected, setSelected] = useState<string[]>([]);
  const [rangeMode, setRangeMode] = useState(true);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [draft, setDraft] = useState<TimeRange[] | null>(null);

  const save = (next: Partial<HolidayHours>) => onChange(serializeHolidayHours({ ...h, ...next }));
  const resolved = (d: string): DayHours & { special: boolean } => hoursOn({ ...week, especiais: h.days }, d);

  function tap(d: string) {
    setDraft(null);
    if (rangeMode) {
      if (!anchor) {
        setAnchor(d);
        setSelected([d]);
        return;
      }
      const [a, b] = anchor <= d ? [anchor, d] : [d, anchor];
      const days: string[] = [];
      for (let x = a; x <= b && days.length < 62; x = addDays(x, 1)) days.push(x);
      setSelected(days);
      setAnchor(null);
      return;
    }
    setAnchor(null);
    setSelected(s => (s.includes(d) ? s.filter(x => x !== d) : [...s, d].sort()));
  }

  function apply(dh: DayHours | null) {
    const days = { ...h.days };
    // Fica gravado o que a pessoa marcou (um domingo nas férias também);
    // "Horário normal" é que desmarca.
    for (const d of selected) {
      if (dh) days[d] = dh;
      else delete days[d];
    }
    save({ days });
    setSelected([]);
    setAnchor(null);
    setDraft(null);
  }

  function openDraft() {
    const first = selected.map(resolved).find(x => !x.closed && x.ranges.length);
    setDraft(first ? first.ranges.map(r => ({ ...r })) : [{ open: '08:00', close: '12:00' }]);
  }

  // Grade do mês: começa no domingo da primeira semana.
  const first = `${month}-01`;
  const cells: Array<string | null> = Array.from({ length: weekdayOf(first) }, () => null);
  for (let d = first; monthOf(d) === month; d = addDays(d, 1)) cells.push(d);

  // Resumo: dias marcados seguidos com o mesmo horário viram uma linha.
  const groups = useMemo(() => {
    const out: Array<{ from: string; to: string; hours: DayHours; dates: string[] }> = [];
    for (const d of Object.keys(h.days).sort()) {
      const last = out[out.length - 1];
      if (last && addDays(last.to, 1) === d && sameHours(last.hours, h.days[d])) {
        last.to = d;
        last.dates.push(d);
      } else out.push({ from: d, to: d, hours: h.days[d], dates: [d] });
    }
    return out;
  }, [h.days]);

  const draftError = draft ? rangesError(draft) : '';

  return (
    <div className="flex flex-col gap-4">
      <Toggle
        label="Mostrar o horário de fim de ano"
        checked={h.on}
        onChange={on => save({ on })}
        hint="Aparece como um aviso curto na página inicial: se a loja está aberta, quando fecha, quando volta e os dias com horário diferente. Vale também para o aberto agora do rodapé, o WhatsApp e o prazo de retirada e entrega local. Some sozinho depois da volta."
      />

      {h.on && (
        <>
          <F
            label="Título"
            value={h.title}
            onChange={title => save({ title })}
            maxLength={60}
            placeholder={HOLIDAY_TITLE}
          />

          <div className="border-mist border rounded-xl">
            {/* Mês e jeito de tocar */}
            <div className="border-mist flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Mês anterior"
                  onClick={() => setMonth(m => shiftMonth(m, -1))}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-mid transition-colors hover:bg-paper hover:text-ink"
                >
                  <svg
                    aria-hidden="true"
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M15 6l-6 6 6 6" />
                  </svg>
                </button>
                <p
                  className="min-w-[9.5rem] text-center text-[15px] font-bold text-ink sm:text-[14px]"
                  aria-live="polite"
                >
                  {MONTHS[Number(month.slice(5, 7)) - 1]} {month.slice(0, 4)}
                </p>
                <button
                  type="button"
                  aria-label="Próximo mês"
                  onClick={() => setMonth(m => shiftMonth(m, 1))}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-mid transition-colors hover:bg-paper hover:text-ink"
                >
                  <svg
                    aria-hidden="true"
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M9 6l6 6-6 6" />
                  </svg>
                </button>
              </div>
              <div
                role="radiogroup"
                aria-label="Como escolher os dias"
                className="bg-paper flex rounded-full p-0.5 text-[13px] font-semibold sm:text-[12px]"
              >
                {[
                  { v: true, l: 'Período' },
                  { v: false, l: 'Dia a dia' },
                ].map(o => (
                  <button
                    key={o.l}
                    type="button"
                    role="radio"
                    aria-checked={rangeMode === o.v}
                    onClick={() => {
                      setRangeMode(o.v);
                      setAnchor(null);
                      setSelected([]);
                      setDraft(null);
                    }}
                    className={`h-8 rounded-full px-3.5 transition-colors ${rangeMode === o.v ? 'bg-white text-ink shadow-sm dark:bg-warm' : 'text-faint hover:text-ink'}`}
                  >
                    {o.l}
                  </button>
                ))}
              </div>
            </div>

            <p className="px-3 pt-2.5 text-[13px] text-faint sm:text-[12px]">
              {rangeMode
                ? anchor
                  ? `Agora toque no último dia (começa em ${dm(anchor)}).`
                  : 'Toque no primeiro e no último dia do período.'
                : 'Toque nos dias que quer mudar. Pode escolher vários.'}
            </p>

            {/* Calendário */}
            <div className="grid grid-cols-7 gap-1 px-2 pt-2 pb-3 sm:gap-1.5 sm:px-3">
              {WEEK_HEAD.map((w, i) => (
                <span
                  key={i}
                  aria-hidden="true"
                  className="pb-1 text-center text-[13px] font-bold tracking-[0.1em] text-faint sm:text-[12px]"
                >
                  {w}
                </span>
              ))}
              {cells.map((d, i) => {
                if (!d) return <span key={`v${i}`} />;
                const r = resolved(d);
                const closed = r.closed || !r.ranges.length;
                const sel = selected.includes(d);
                const isAnchor = anchor === d;
                const past = d < today;
                const ink = past ? 'text-faint' : 'text-ink';
                const label = `${WEEK[weekdayOf(d)]} ${dm(d)}: ${rangesText({ closed, ranges: r.ranges })}${r.special ? ' (marcado)' : ''}`;
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={sel}
                    onClick={() => tap(d)}
                    className={`border relative flex min-h-[52px] flex-col items-center justify-start overflow-hidden rounded-lg pt-1.5 pb-1 transition-[background-color,border-color,transform] duration-150 active:scale-95 sm:min-h-[60px] ${
                      sel
                        ? 'border-ink bg-ink text-paper'
                        : r.special && closed
                          ? `fda-pausa border-clay/30 ${ink}`
                          : r.special
                            ? `border-clay/40 bg-clay/[0.07] ${ink}`
                            : `border-transparent hover:border-mist hover:bg-paper ${ink}`
                    } ${isAnchor ? 'ring-2 ring-clay ring-offset-1' : ''}`}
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
                      className={`tabular-nums mt-1 px-0.5 text-[13px] leading-tight font-medium sm:text-[12px] ${sel ? 'text-paper/80' : r.special ? 'text-clay' : 'text-faint'}`}
                    >
                      {closed ? (
                        r.special ? (
                          <span className="hidden sm:inline">Fechado</span>
                        ) : (
                          ''
                        )
                      ) : (
                        shortTime(r.ranges[0].open)
                      )}
                      {!closed && r.special && r.ranges.length > 1 && <span className="hidden sm:inline">+</span>}
                    </span>
                  </button>
                );
              })}
            </div>

            <div
              aria-hidden="true"
              className="flex flex-wrap gap-x-4 gap-y-1 px-3 pb-3 text-[13px] text-faint sm:text-[12px]"
            >
              <span className="flex items-center gap-1.5">
                <span className="border fda-pausa h-3 w-3 rounded-[3px] border-clay/30" />
                Fechado
              </span>
              <span className="flex items-center gap-1.5">
                <span className="border h-3 w-3 rounded-[3px] border-clay/40 bg-clay/[0.07]" />
                Horário especial
              </span>
              <span className="flex items-center gap-1.5">
                <span className="text-[13px] font-medium sm:text-[12px]">7h15</span>abre às (normal)
              </span>
            </div>

            {/* O que fazer com os dias escolhidos */}
            {selected.length > 0 && !(rangeMode && anchor) && (
              <div className="border-mist border-t bg-paper/60 px-3 py-3">
                <p className="text-[13px] font-semibold text-ink sm:text-[12.5px]">
                  {selected.length === 1
                    ? `${WEEK[weekdayOf(selected[0])]} ${dm(selected[0])}`
                    : `${selected.length} dias`}
                  {selected.length > 1 && (
                    <span className="font-normal text-faint">
                      {' · '}
                      {selected.every((d, i) => i === 0 || addDays(selected[i - 1], 1) === d)
                        ? `${dm(selected[0])} a ${dm(selected[selected.length - 1])}`
                        : selected.length <= 4
                          ? `${selected.slice(0, -1).map(dm).join(', ')} e ${dm(selected[selected.length - 1])}`
                          : 'escolhidos no calendário'}
                    </span>
                  )}
                </p>
                {!draft ? (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => apply({ closed: true, ranges: [] })}
                      className="h-10 rounded-full bg-clay px-4 text-[15px] font-semibold text-white transition-opacity hover:opacity-90 sm:text-[13px]"
                    >
                      Fechado
                    </button>
                    <button
                      type="button"
                      onClick={openDraft}
                      className="h-10 rounded-full bg-ink px-4 text-[15px] font-semibold text-paper transition-opacity hover:opacity-90 sm:text-[13px]"
                    >
                      Horário especial
                    </button>
                    <button
                      type="button"
                      onClick={() => apply(null)}
                      className="border-mist border bg-white h-10 rounded-full px-4 text-[15px] font-semibold text-mid transition-colors hover:text-ink sm:text-[13px] dark:bg-warm"
                    >
                      Horário normal
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelected([]);
                        setAnchor(null);
                      }}
                      className="h-10 px-2 text-[15px] font-medium text-faint transition-colors hover:text-ink sm:text-[13px]"
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <div className="mt-2.5 flex flex-col gap-2">
                    {draft.map((r, i) => (
                      <div key={i} className="flex items-center gap-1.5 sm:gap-2">
                        <input
                          type="time"
                          value={r.open}
                          aria-label={`Abre${draft.length > 1 ? ` (horário ${i + 1})` : ''}`}
                          onChange={e =>
                            setDraft(dr => dr!.map((x, j) => (j === i ? { ...x, open: e.target.value } : x)))
                          }
                          className="border-mist border bg-white tabular-nums min-w-0 flex-1 rounded-xl px-2.5 py-2.5 text-[15px] sm:max-w-[9rem] dark:bg-warm"
                        />
                        <span className="text-[13px] text-faint sm:text-[12px]">até</span>
                        <input
                          type="time"
                          value={r.close}
                          aria-label={`Fecha${draft.length > 1 ? ` (horário ${i + 1})` : ''}`}
                          onChange={e =>
                            setDraft(dr => dr!.map((x, j) => (j === i ? { ...x, close: e.target.value } : x)))
                          }
                          className="border-mist border bg-white tabular-nums min-w-0 flex-1 rounded-xl px-2.5 py-2.5 text-[15px] sm:max-w-[9rem] dark:bg-warm"
                        />
                        {draft.length > 1 && (
                          <button
                            type="button"
                            aria-label="Tirar esse horário"
                            onClick={() => setDraft(dr => dr!.filter((_, j) => j !== i))}
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:text-red-600"
                          >
                            <svg
                              aria-hidden="true"
                              width="13"
                              height="13"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                            >
                              <path d="M18 6L6 18M6 6l12 12" />
                            </svg>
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
                        onClick={() =>
                          apply({ closed: false, ranges: [...draft].sort((a, b) => a.open.localeCompare(b.open)) })
                        }
                        className="h-10 rounded-full bg-ink px-4 text-[15px] font-semibold text-paper transition-opacity hover:opacity-90 disabled:opacity-40 sm:text-[13px]"
                      >
                        Usar {selected.length === 1 ? 'nesse dia' : `nos ${selected.length} dias`}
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
                )}
              </div>
            )}
          </div>

          {/* Resumo do que está marcado */}
          {groups.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <p className="text-[15px] font-semibold text-mid sm:text-[13px]">Dias marcados</p>
              <ul className="border-mist border divide-y divide-mist rounded-xl">
                {groups.map(g => (
                  <li key={g.from} className="flex items-center gap-3 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMonth(monthOf(g.from));
                        setRangeMode(g.dates.length > 1);
                        setSelected(g.dates);
                        setAnchor(null);
                        setDraft(null);
                      }}
                      className="min-w-0 flex-1 py-1 text-left"
                    >
                      <span
                        className={`mr-2 inline-block h-2 w-2 rounded-full align-middle ${g.hours.closed ? 'bg-clay' : 'bg-ink'}`}
                      />
                      <span className="text-[15px] font-semibold text-ink sm:text-[13px]">
                        {g.from === g.to ? `${WEEK[weekdayOf(g.from)]} ${dm(g.from)}` : `${dm(g.from)} a ${dm(g.to)}`}
                      </span>
                      <span className="text-[13px] text-mid sm:text-[12.5px]">
                        {' '}
                        · {rangesText(g.hours)}
                        {g.dates.length > 2 ? ` (${g.dates.length} dias)` : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Desmarcar ${dm(g.from)}${g.from === g.to ? '' : ` a ${dm(g.to)}`}`}
                      onClick={() => {
                        const days = { ...h.days };
                        for (const d of g.dates) delete days[d];
                        save({ days });
                        setSelected([]);
                      }}
                      className="flex h-9 shrink-0 items-center rounded-full px-2.5 text-[15px] font-medium text-faint transition-colors hover:bg-red-50 hover:text-red-600 sm:text-[12px] dark:hover:bg-red-500/10"
                    >
                      Desmarcar
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-[13px] text-faint sm:text-[12px]">
              Nenhum dia marcado ainda. Os outros dias seguem o horário de funcionamento normal.
            </p>
          )}

          <TA
            label="Recado (opcional)"
            value={h.note}
            onChange={note => save({ note: note.slice(0, 200) })}
            rows={2}
            placeholder="Se não puder vir nesse horário, chame no WhatsApp que a gente combina."
            hint="Aparece no fim do aviso, junto do link do WhatsApp."
          />
        </>
      )}
    </div>
  );
}
