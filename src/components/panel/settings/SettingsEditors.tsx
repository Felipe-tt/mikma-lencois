'use client';

import React, { useState } from 'react';

import { IconX } from '@/components/ui/Icon';
import { formatMeasure, parseMeasure } from '@/lib/catalog/measures';

import { F, Row, TA } from './SettingsFields';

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

/* ── Table editor (reusável para guias) ────────────────────────────────── */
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
