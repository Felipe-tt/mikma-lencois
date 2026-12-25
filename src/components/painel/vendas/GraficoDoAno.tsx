'use client';
import { useState } from 'react';

import type { Fatia } from '@/lib/orders/vendasPeriodo';
import { formatCurrency } from '@/lib/utils/format';

import { scaleTop, shortReais } from './grafico';
import { Legend } from './GraficoDoMes';
import { capitalize, shortMonth, monthName, ordersAndValue } from './textos';

interface Props {
  fatias: Fatia[];
  anterior: Fatia[];
  ano: string;
  /** Índice do mês de hoje, no ano de hoje: os seguintes ainda não chegaram. */
  ultimo: number;
  onAbrirMes: (month: string) => void;
}

const HEIGHT = 200;

/**
 * Cada mês do ano numa coluna, com o mesmo mês do ano anterior em sombra
 * atrás. Cada coluna é um botão: toque abre aquele mês.
 */
export function YearChart({ fatias, anterior, ano, ultimo, onAbrirMes }: Props) {
  const [focused, setFocused] = useState<number | null>(null);
  const hasPrevious = anterior.some(f => f.revenue > 0);
  const scaleMax = scaleTop(Math.max(...fatias.map(f => f.revenue), ...anterior.map(f => f.revenue)));
  const heightOf = (v: number) => `${(v / scaleMax) * 100}%`;
  const previousYear = String(Number(ano) - 1);

  return (
    <div>
      <div className="relative" style={{ height: HEIGHT }}>
        <div aria-hidden="true" className="absolute inset-x-0 top-0 bottom-7">
          {[1, 0.5].map(p => (
            <div key={p} className="border-mist absolute inset-x-0 border-t" style={{ bottom: `${p * 100}%` }}>
              <span className="absolute -top-5 left-0 text-[12px] text-faint">{shortReais(scaleMax * p)}</span>
            </div>
          ))}
          <div className="absolute inset-x-0 bottom-0 border-t border-mist-d" />
        </div>
        <ol className="absolute inset-0 grid grid-cols-12">
          {fatias.map((f, i) => {
            const before = anterior[i]?.revenue ?? 0;
            const futuro = i > ultimo;
            const label = `${monthName(f.chave)} de ${ano}`;
            return (
              <li key={f.chave} className="relative">
                <button
                  type="button"
                  disabled={futuro}
                  onClick={() => onAbrirMes(f.chave)}
                  onPointerEnter={e => e.pointerType === 'mouse' && setFocused(i)}
                  onPointerLeave={() => setFocused(null)}
                  onFocus={() => setFocused(i)}
                  onBlur={() => setFocused(null)}
                  aria-label={
                    futuro
                      ? `${capitalize(label)}: ainda não chegou`
                      : `${capitalize(label)}: ${ordersAndValue(f.orders, f.revenue)}. Abrir o mês.`
                  }
                  className="group flex h-full w-full flex-col items-center justify-end rounded-lg outline-offset-2 transition-colors duration-150 enabled:hover:bg-warm/70 disabled:cursor-default"
                >
                  <span className="relative flex w-full flex-1 items-end justify-center">
                    {hasPrevious && before > 0 && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 w-[min(28px,70%)] rounded-t-[4px] bg-faint/25"
                        style={{ height: heightOf(before) }}
                      />
                    )}
                    {f.revenue > 0 && (
                      <span
                        aria-hidden="true"
                        className="relative w-[min(18px,46%)] rounded-t-[4px] bg-clay transition-opacity duration-150 group-hover:opacity-85"
                        style={{ height: heightOf(f.revenue) }}
                      />
                    )}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`flex h-7 items-end text-[12px] ${i === ultimo ? 'font-semibold text-clay' : 'text-faint'}`}
                  >
                    {shortMonth(f.chave)}
                  </span>
                </button>
                {focused === i && !futuro && (
                  <div
                    aria-hidden="true"
                    className={`border border-mist bg-paper pointer-events-none absolute -top-2 z-10 w-max max-w-[240px] -translate-y-full rounded-xl px-3.5 py-2.5 text-[14px] leading-snug shadow-card-hover ${i < 3 ? 'left-0' : i > 8 ? 'right-0' : 'left-1/2 -translate-x-1/2'}`}
                  >
                    <p className="font-semibold text-ink">{capitalize(label)}</p>
                    <p className="text-ink">{capitalize(ordersAndValue(f.orders, f.revenue))}</p>
                    {hasPrevious && (
                      <p className="text-mid">
                        Em {monthName(f.chave)} de {previousYear}: {formatCurrency(before)}
                      </p>
                    )}
                    <p className="mt-1 text-mid">Toque ou clique para abrir o mês</p>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
      <Legend
        itens={[
          { nome: ano, classe: 'bg-clay', barra: true },
          ...(hasPrevious ? [{ nome: previousYear, classe: 'bg-faint/25', barra: true }] : []),
        ]}
      />
    </div>
  );
}
