'use client';
import React, { useId, useState } from 'react';

import { PreviewButton } from '@/components/painel/PreviewModal';
import {
  IconStore,
  IconImage,
  IconBox,
  IconTruck,
  IconEdit,
  IconPin,
  IconPhone,
  IconClock,
  IconAlert,
  IconCheck,
  IconTrend,
  IconBolt,
  IconShield,
  IconRuler,
  IconGift,
  IconBell,
  IconCard,
  IconReceipt,
  IconSettings,
  IconInfo,
  IconX,
  IconInventory,
  IconMail,
} from '@/components/ui/Icon';
import { formatMeasure, parseMeasure } from '@/lib/catalog/measures';
import { formatKeepingCaret, isDigit } from '@/lib/shared/maskInput';
import { parseBRL } from '@/lib/shared/parseBRL';

/* ── Card container ────────────────────────────────────────────────────── */
export const CARD_ICON_MAP: Record<string, React.FC<{ size?: number; className?: string }>> = {
  loja: IconStore,
  vitrine: IconImage,
  produto: IconBox,
  entrega: IconTruck,
  edit: IconEdit,
  pin: IconPin,
  phone: IconPhone,
  clock: IconClock,
  alert: IconAlert,
  check: IconCheck,
  trend: IconTrend,
  bolt: IconBolt,
  shield: IconShield,
  ruler: IconRuler,
  gift: IconGift,
  bell: IconBell,
  card: IconCard,
  receipt: IconReceipt,
  settings: IconSettings,
  info: IconInfo,
  inventory: IconInventory,
  mail: IconMail,
  book: IconShield,
  megaphone: IconBell,
  frame: IconImage,
  timer: IconClock,
  tag: IconReceipt,
};

export function Card({
  icon,
  title,
  desc,
  children,
  onPreview,
}: {
  icon: string;
  title: string;
  desc: string;
  children: React.ReactNode;
  onPreview?: () => void;
}) {
  const IconComp = CARD_ICON_MAP[icon];
  return (
    <div className="border border-mist bg-white overflow-hidden rounded-xl dark:bg-warm">
      <div className="bg-paper border-mist flex items-start justify-between gap-3 border-b px-5 py-4">
        <div className="flex items-start gap-3">
          {IconComp ? <IconComp size={18} className="mt-0.5 shrink-0 text-mid" /> : null}
          <div>
            <p className="text-[15px] font-bold text-ink">{title}</p>
            <p className="mt-0.5 text-[15px] leading-snug text-mid sm:text-[13px]">{desc}</p>
          </div>
        </div>
        {onPreview && (
          <div className="shrink-0 pt-0.5">
            <PreviewButton onClick={onPreview} />
          </div>
        )}
      </div>
      <div className="flex flex-col gap-4 px-5 py-5">{children}</div>
    </div>
  );
}

/* ── Campos ────────────────────────────────────────────────────────────── */
export function Row({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>;
}
export function Divider({ label }: { label: string }) {
  return (
    <div className="-mx-5 flex items-center gap-3 border-t border-warm px-5 pt-3 pb-0.5">
      <span className="text-[15px] font-bold text-ink sm:text-[14px]">{label}</span>
    </div>
  );
}
export function Info({ children }: { children: React.ReactNode }) {
  return (
    <div className="border -mt-1 flex gap-2 rounded-sm border-blue-100 bg-blue-50 px-3 py-2.5">
      <IconInfo size={13} className="mt-0.5 shrink-0 text-blue-400" />
      <p className="text-[15px] leading-snug text-blue-700 sm:text-[13px]">{children}</p>
    </div>
  );
}
// Exemplos nos campos com "Ex.:" e mais claros: sem isso "Rua das Flores",
// "Centro" etc. pareciam valores já salvos. Formatos (CNPJ, CEP, URL) ficam
// como estão.
function examplePlaceholder(p?: string) {
  if (!p || /^https?:/.test(p) || /0{3,}/.test(p)) return p;
  return `Ex.: ${p}`;
}

// inputMode/type certos trazem o teclado certo no celular (números pro
// CEP, telefone pro WhatsApp, @ pro e-mail); antes todo campo abria o
// teclado de letras.
export function F({
  label,
  value,
  onChange,
  hint,
  placeholder,
  maxLength,
  type = 'text',
  inputMode,
  autoComplete,
  mask,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** Máscara (CNPJ, CEP, telefone): aplicada sem o cursor pular para o fim. */
  mask?: (v: string) => string;
  hint?: string;
  placeholder?: string;
  maxLength?: number;
  type?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  autoComplete?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-semibold text-ink sm:text-[14px]">
        {label}
      </label>
      <input
        id={id}
        type={type}
        inputMode={inputMode}
        autoComplete={autoComplete}
        value={value}
        onChange={e =>
          onChange(
            mask
              ? formatKeepingCaret(e.currentTarget, mask, isDigit, {
                  prev: value,
                  inputType: (e.nativeEvent as InputEvent).inputType,
                })
              : e.target.value,
          )
        }
        placeholder={examplePlaceholder(placeholder)}
        maxLength={maxLength}
        {...(type === 'url' || type === 'email'
          ? { autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false }
          : {})}
        className="panel-input placeholder:text-faint/60 placeholder:italic"
      />
      {hint && <p className="mt-1.5 text-[15px] leading-snug text-mid sm:text-[13px]">{hint}</p>}
    </div>
  );
}
export function TA({
  label,
  value,
  onChange,
  rows = 3,
  placeholder,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
  hint?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-semibold text-ink sm:text-[14px]">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        onChange={e => onChange(e.target.value)}
        rows={rows}
        placeholder={examplePlaceholder(placeholder)}
        className="panel-input resize-y placeholder:text-faint/60 placeholder:italic"
      />
      {hint && <p className="mt-1.5 text-[15px] leading-snug text-mid sm:text-[13px]">{hint}</p>}
    </div>
  );
}
export function Toggle({
  label,
  checked,
  onChange,
  hint,
  warn,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
  warn?: string;
  disabled?: boolean;
}) {
  // Chave maior e com "Ligado"/"Desligado" escrito ao lado: só a cor da
  // bolinha não dizia a quem não está acostumado se a opção estava valendo.
  return (
    <div>
      <label
        className={`flex min-h-12 items-center gap-3 select-none ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
      >
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          disabled={disabled}
          onClick={() => onChange(!checked)}
          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-150 ${checked ? 'bg-clay' : 'bg-mist-d'}`}
        >
          <span
            className={`bg-white absolute top-0.5 left-0.5 h-6 w-6 rounded-full shadow-sm transition-transform duration-150 motion-reduce:transition-none ${checked ? 'translate-x-5' : 'translate-x-0'}`}
          />
        </button>
        <span className="min-w-0 flex-1 text-[15px] leading-snug font-semibold text-ink">{label}</span>
        <span
          aria-hidden="true"
          className={`shrink-0 text-[15px] font-semibold sm:text-[13px] ${checked ? 'text-clay' : 'text-faint'}`}
        >
          {checked ? 'Ligado' : 'Desligado'}
        </span>
      </label>
      {hint && <p className="mt-1 text-[15px] leading-snug text-mid sm:text-[13px]">{hint}</p>}
      {checked && warn && (
        <p className="mt-1.5 text-[15px] leading-snug font-semibold text-clay sm:text-[13px]">{warn}</p>
      )}
    </div>
  );
}

export function Num({
  label,
  value,
  onChange,
  hint,
  min,
  max,
  money,
  reais = money,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  hint?: string;
  min?: number;
  max?: number;
  step?: number;
  /** Valor em reais: mostra sempre com centavos (0,80, não 0,8). */
  money?: boolean;
  /**
   * Lê como dinheiro ("1.000" = mil, "1.299,90"). Sem isso o ponto é
   * decimal, como na latitude; num campo em R$, "1.000" virava R$ 1,00.
   */
  reais?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-semibold text-ink sm:text-[14px]">
        {label}
      </label>
      {/* Texto livre enquanto edita: antes apagar o campo pra digitar outro
          número fazia ele voltar pra 0 na hora. Campo vazio ao sair volta
          pro último valor válido. */}
      <input
        id={id}
        type="text"
        inputMode={min !== undefined && min >= 0 ? 'decimal' : undefined}
        value={draft ?? (money ? value.toFixed(2) : String(value)).replace('.', ',')}
        onFocus={() => setDraft(String(value).replace('.', ','))}
        onChange={e => {
          setDraft(e.target.value);
          const n = reais ? parseBRL(e.target.value) : parseFloat(e.target.value.replace(',', '.'));
          if (Number.isFinite(n)) onChange(clamp(n));
        }}
        onBlur={() => setDraft(null)}
        className="panel-input"
      />
      {hint && <p className="mt-1.5 text-[15px] leading-snug text-mid sm:text-[13px]">{hint}</p>}
    </div>
  );
}

/* ── Table editor (reusável para guias) ────────────────────────────────── */
/**
 * Medida da peça em três campos (cm): largura × comprimento × altura. Salva
 * já no padrão ("88 × 188 × 40 cm"); valor antigo em texto livre é lido e
 * convertido (metro vira centímetro).
 */
interface MeasureParts {
  l: string;
  c: string;
  a: string;
}
const measureStr = (x?: number) => (x != null ? String(x).replace('.', ',') : '');
const measureNum = (x: string) => (x ? Number(x.replace(',', '.')) || undefined : undefined);

function measureParts(value: string): MeasureParts {
  const m = parseMeasure(value);
  return { l: measureStr(m.l), c: measureStr(m.c), a: measureStr(m.a) };
}

function partsMeasure(p: MeasureParts) {
  return { l: measureNum(p.l), c: measureNum(p.c), a: measureNum(p.a) };
}

function MeasureInput({ value, label, onChange }: { value: string; label: string; onChange: (v: string) => void }) {
  const [parts, setParts] = useState(() => measureParts(value));
  // Valor trocado de fora (configurações carregando, linha removida acima):
  // ressincroniza os campos no próprio render. Enquanto digita, o valor
  // formatado bate e nada muda.
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    if (formatMeasure(partsMeasure(parts)) !== value) setParts(measureParts(value));
  }
  const update = (k: 'l' | 'c' | 'a', v: string) => {
    const clean = v.replace(/[^\d,.]/g, '').slice(0, 6);
    const next = { ...parts, [k]: clean };
    setParts(next);
    onChange(formatMeasure(partsMeasure(next)));
  };
  const box =
    'w-full min-w-0 border border-mist bg-white dark:bg-warm px-1.5 py-2 text-[15px] sm:text-sm text-center tabular-nums focus:outline-none focus:ring-1 focus:ring-clay-l/30 rounded-lg placeholder:text-[13px] sm:placeholder:text-[12px]';
  return (
    <div className="flex items-center gap-1" role="group" aria-label={`${label} (cm)`}>
      <input
        inputMode="decimal"
        value={parts.l}
        onChange={e => update('l', e.target.value)}
        placeholder="Larg."
        aria-label="Largura (cm)"
        className={box}
      />
      <span className="text-[13px] text-faint sm:text-[12px]">×</span>
      <input
        inputMode="decimal"
        value={parts.c}
        onChange={e => update('c', e.target.value)}
        placeholder="Compr."
        aria-label="Comprimento (cm)"
        className={box}
      />
      <span className="text-[13px] text-faint sm:text-[12px]">×</span>
      <input
        inputMode="decimal"
        value={parts.a}
        onChange={e => update('a', e.target.value)}
        placeholder="Alt."
        aria-label="Altura (cm), opcional"
        className={box}
      />
    </div>
  );
}

export function TableEditor({
  colsJson,
  rowsJson,
  onRowsChange,
  measures = false,
}: {
  colsJson: string;
  rowsJson: string;
  onRowsChange: (v: string) => void;
  /** Colunas depois da primeira são medidas L × C × A (guia de medidas por peça). */
  measures?: boolean;
}) {
  let cols: string[] = [];
  let rows: Array<Record<string, string>> = [];
  try {
    cols = JSON.parse(colsJson || '[]');
  } catch {}
  try {
    rows = JSON.parse(rowsJson || '[]');
  } catch {}

  if (!cols.length) return <p className="text-[15px] text-faint sm:text-[12px]">Defina as colunas acima primeiro.</p>;

  return (
    <div className="flex flex-col gap-2">
      {/* Header */}
      <div
        className={`${measures ? 'hidden sm:grid' : 'grid'} [grid-template-columns:repeat(var(--cols),1fr)] gap-2 pr-8`}
        style={{ '--cols': cols.length } as React.CSSProperties}
      >
        {cols.map(c => (
          <p key={c} className="text-[15px] font-bold text-faint sm:text-[13px]">
            {c}
          </p>
        ))}
      </div>
      {/* Rows */}
      {rows.map((row, i) => (
        // No celular, a tabela de medidas vira um cartão por linha: as três
        // caixas (L × C × A) de cada peça não cabem lado a lado na tela.
        <div
          key={i}
          className={
            measures
              ? 'border border-mist relative flex flex-col gap-2 rounded-xl p-3 pr-10 sm:flex-row sm:items-center sm:border-0 sm:p-0 sm:pr-0'
              : 'flex items-center gap-2'
          }
        >
          <div
            className={`grid flex-1 gap-2 ${measures ? 'sm:[grid-template-columns:repeat(var(--cols),1fr)]' : '[grid-template-columns:repeat(var(--cols),1fr)]'}`}
            style={{ '--cols': cols.length } as React.CSSProperties}
          >
            {cols.map((col, j) => {
              const setCell = (v: string) => {
                const next = [...rows];
                next[i] = { ...next[i], [col]: v };
                onRowsChange(JSON.stringify(next));
              };
              // Primeira coluna: nome do tamanho. As outras: medida da peça.
              return j === 0 || !measures ? (
                <input
                  key={col}
                  type="text"
                  value={row[col] ?? ''}
                  placeholder={col}
                  aria-label={`${col}, linha ${i + 1}`}
                  onChange={e => setCell(e.target.value)}
                  className="border border-mist bg-white w-full rounded-xl px-2.5 py-2 text-[15px] focus:ring-1 focus:ring-clay-l/30 focus:outline-none sm:text-sm dark:bg-warm"
                />
              ) : (
                <div key={col} className="min-w-0">
                  <p className="mb-1 text-[15px] font-bold text-faint sm:hidden sm:text-[13px]">{col}</p>
                  <MeasureInput value={row[col] ?? ''} label={`${col}, linha ${i + 1}`} onChange={setCell} />
                </div>
              );
            })}
          </div>
          <button
            onClick={() => onRowsChange(JSON.stringify(rows.filter((_, idx) => idx !== i)))}
            aria-label={`Remover linha ${i + 1}`}
            className={`flex h-7 w-7 shrink-0 items-center justify-center text-[15px] text-faint transition-colors hover:text-red-400 sm:text-sm ${measures ? 'absolute top-3.5 right-2 sm:static' : ''}`}
          >
            <IconX size={14} />
          </button>
        </div>
      ))}
      <button
        onClick={() => onRowsChange(JSON.stringify([...rows, Object.fromEntries(cols.map(c => [c, '']))]))}
        className="mt-1 border-2 border-dashed border-clay-l/25 py-2.5 text-[15px] font-semibold text-clay transition-[background-color,border-color] hover:border-clay-l/50 hover:bg-clay-l/5 sm:text-[12px]"
      >
        + Adicionar linha
      </button>
    </div>
  );
}

/* ── Timeline ──────────────────────────────────────────────────────────── */
interface TLItem {
  year: string;
  label: string;
  desc: string;
}
export function TimelineEditor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  let items: TLItem[] = [];
  try {
    items = JSON.parse(value) || [];
  } catch {}
  const upd = (next: TLItem[]) => onChange(JSON.stringify(next));

  return (
    <div className="flex flex-col gap-3">
      {items.length === 0 && (
        <p className="border border-mist rounded-xl border-dashed py-4 text-center text-[15px] text-faint sm:text-[12px]">
          Nenhum marco ainda, clique abaixo para adicionar
        </p>
      )}
      {items.map((item, i) => (
        <div key={i} className="border border-mist flex flex-col gap-3 rounded-xl p-4">
          <div className="flex items-center justify-between">
            <p className="text-[15px] font-bold text-ink sm:text-[12px]">Marco {i + 1}</p>
            <button
              onClick={() => upd(items.filter((_, idx) => idx !== i))}
              className="text-[15px] text-faint transition-colors hover:text-red-500 sm:text-[12px]"
            >
              Remover
            </button>
          </div>
          <Row>
            <F
              label="Ano"
              value={item.year}
              onChange={v => upd(items.map((it, idx) => (idx === i ? { ...it, year: v } : it)))}
              placeholder="2018"
            />
            <F
              label="Nome do marco"
              value={item.label}
              onChange={v => upd(items.map((it, idx) => (idx === i ? { ...it, label: v } : it)))}
              placeholder="Fundação"
            />
          </Row>
          <TA
            label="O que aconteceu?"
            rows={2}
            value={item.desc}
            onChange={v => upd(items.map((it, idx) => (idx === i ? { ...it, desc: v } : it)))}
            placeholder="Descreva esse momento da história da empresa..."
          />
        </div>
      ))}
      <button
        onClick={() => upd([...items, { year: '', label: '', desc: '' }])}
        className="border-2 border-dashed border-clay-l/30 py-3 text-[15px] font-semibold text-clay transition-colors hover:bg-clay-l/5 sm:text-[13px]"
      >
        + Adicionar marco
      </button>
    </div>
  );
}
