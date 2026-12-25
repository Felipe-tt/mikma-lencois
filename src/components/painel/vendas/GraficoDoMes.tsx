'use client';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { cumulativeSum, type Slice } from '@/lib/orders/vendasPeriodo';
import { formatCurrency } from '@/lib/utils/format';

import { scaleTop, shortReais } from './grafico';
import { dayInWords, capitalize, ordersAndValue } from './textos';

interface Props {
  fatias: Slice[];
  anterior: Slice[];
  nomeAtual: string;
  nomeAnterior: string;
  /** Índice do último dia que já aconteceu (hoje, no mês de hoje). */
  ultimo: number;
  /** Índice de hoje, para marcar no eixo; null em mês fechado. */
  hoje: number | null;
}

const HEIGHT = 220;
const TOP = 28;
const BASE = 28;
const RIGHT = 10;

/**
 * Quanto o mês já vendeu, dia a dia, somando: a linha sobe a cada venda e
 * cada ponto é um dia com venda. O mês anterior fica numa linha clara, na
 * mesma escala, para comparar o ritmo. Com poucas vendas (o caso comum)
 * continua legível: degraus em vez de barras soltas quase vazias.
 *
 * Toque, mouse ou setas do teclado mostram o dia em palavras.
 */
export function MonthChart({ fatias, anterior, nomeAtual, nomeAnterior, ultimo, hoje }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [focused, setFocused] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const n = fatias.length;
  const cumulative = cumulativeSum(fatias).slice(0, ultimo + 1);
  const previousCumulative = cumulativeSum(anterior).slice(0, n);
  const scaleMax = scaleTop(Math.max(cumulative.at(-1) ?? 0, previousCumulative.at(-1) ?? 0));
  const step = (width - RIGHT) / Math.max(1, n - 1);
  const x = (i: number) => i * step;
  const y = (v: number) => TOP + (HEIGHT - TOP - BASE) * (1 - v / scaleMax);
  const linePath = (vs: number[]) => vs.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const area = cumulative.length
    ? `${linePath(cumulative)}L${x(cumulative.length - 1).toFixed(1)},${y(0)}L0,${y(0)}Z`
    : '';
  const total = cumulative.at(-1) ?? 0;
  const hasPrevious = (previousCumulative.at(-1) ?? 0) > 0;
  // Nada nos dois meses: sem escala de mentira, só a linha de base e o recado.
  const empty = total === 0 && !hasPrevious;

  // Rótulos do eixo: dia 1, a cada 10 dias, o último e "hoje" (os perto
  // de hoje saem para não encostar).
  const ticks = [0, 9, 19, n - 1].filter(i => hoje === null || Math.abs(i - hoje) > 2);

  const pick = (clientX: number) => {
    const el = box.current;
    if (!el) return;
    const i = Math.round((clientX - el.getBoundingClientRect().left) / step);
    setFocused(Math.min(ultimo, Math.max(0, i)));
  };
  const onKeys = (e: KeyboardEvent) => {
    const current = focused ?? ultimo;
    const next = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: ultimo }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setFocused(Math.min(ultimo, Math.max(0, next)));
  };

  const dayText = (i: number) => {
    const f = fatias[i];
    const parts = [
      `${capitalize(dayInWords(f.chave))}: ${ordersAndValue(f.orders, f.revenue)}.`,
      `No mês até aqui: ${formatCurrency(cumulative[i])}.`,
    ];
    if (hasPrevious && i < previousCumulative.length) {
      parts.push(`${capitalize(nomeAnterior)} até o dia ${i + 1}: ${formatCurrency(previousCumulative[i])}.`);
    }
    return parts.join(' ');
  };
  const daysWithSales = fatias.slice(0, ultimo + 1).filter(f => f.revenue > 0);

  return (
    <div>
      <div
        ref={box}
        role="slider"
        tabIndex={0}
        aria-label={`Vendas de ${nomeAtual}, dia a dia`}
        aria-valuemin={1}
        aria-valuemax={ultimo + 1}
        aria-valuenow={(focused ?? ultimo) + 1}
        aria-valuetext={dayText(focused ?? ultimo)}
        onKeyDown={onKeys}
        onFocus={() => setFocused(f => f ?? ultimo)}
        onBlur={() => setFocused(null)}
        onPointerDown={(e: PointerEvent) => pick(e.clientX)}
        onPointerMove={(e: PointerEvent) => (e.pointerType === 'mouse' || e.buttons) && pick(e.clientX)}
        onPointerLeave={(e: PointerEvent) => e.pointerType === 'mouse' && setFocused(null)}
        className="relative touch-pan-y rounded-lg outline-offset-4 select-none"
        style={{ height: HEIGHT }}
      >
        {width > 0 && (
          <svg width={width} height={HEIGHT} aria-hidden="true" className="block overflow-visible">
            {!empty &&
              [scaleMax, scaleMax / 2].map(v => (
                <g key={v}>
                  <line x1={0} x2={width} y1={y(v)} y2={y(v)} className="stroke-mist" strokeWidth={1} />
                  <text x={0} y={y(v) - 6} className="fill-faint text-[12px]">
                    {shortReais(v)}
                  </text>
                </g>
              ))}
            <line x1={0} x2={width} y1={y(0)} y2={y(0)} className="stroke-mist-d" strokeWidth={1} />

            {hasPrevious && (
              <path
                d={linePath(previousCumulative)}
                fill="none"
                className="stroke-faint/55"
                strokeWidth={1.5}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}
            {total > 0 && (
              <>
                <path d={area} className="fill-clay/10" />
                <path
                  d={linePath(cumulative)}
                  fill="none"
                  className="stroke-clay"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </>
            )}
            {fatias
              .slice(0, ultimo + 1)
              .map(
                (f, i) =>
                  f.revenue > 0 && (
                    <circle
                      key={f.chave}
                      cx={x(i)}
                      cy={y(cumulative[i])}
                      r={4}
                      className="fill-clay stroke-paper"
                      strokeWidth={2}
                    />
                  ),
              )}

            {hoje !== null && (
              <line x1={x(hoje)} x2={x(hoje)} y1={y(0)} y2={y(0) + 5} className="stroke-clay" strokeWidth={1.5} />
            )}
            {ticks.map(i => (
              <text
                key={i}
                x={x(i)}
                y={HEIGHT - 6}
                textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}
                className="fill-faint text-[12px]"
              >
                {i + 1}
              </text>
            ))}
            {hoje !== null && (
              <text
                x={x(hoje)}
                y={HEIGHT - 6}
                textAnchor={hoje > n - 3 ? 'end' : 'middle'}
                className="fill-clay text-[12px] font-semibold"
              >
                hoje
              </text>
            )}

            {empty && (
              <text x={width / 2} y={y(scaleMax / 4)} textAnchor="middle" className="fill-faint text-[14px]">
                Cada venda faz a linha subir.
              </text>
            )}

            {focused !== null && (
              <g>
                <line
                  x1={x(focused)}
                  x2={x(focused)}
                  y1={TOP - 8}
                  y2={y(0)}
                  className="stroke-ink/25"
                  strokeWidth={1}
                />
                {hasPrevious && focused < previousCumulative.length && (
                  <circle
                    cx={x(focused)}
                    cy={y(previousCumulative[focused])}
                    r={4}
                    className="fill-faint stroke-paper"
                    strokeWidth={2}
                  />
                )}
                <circle
                  cx={x(focused)}
                  cy={y(cumulative[focused])}
                  r={5}
                  className="fill-clay stroke-paper"
                  strokeWidth={2}
                />
              </g>
            )}
          </svg>
        )}

        {focused !== null && width > 0 && (
          <Tooltip x={x(focused)} largura={width}>
            <p className="font-semibold text-ink">{capitalize(dayInWords(fatias[focused].chave))}</p>
            <p className="text-ink">{capitalize(ordersAndValue(fatias[focused].orders, fatias[focused].revenue))}</p>
            <p className="mt-1 flex items-center gap-2 text-mid">
              <span aria-hidden="true" className="h-0.5 w-3 rounded-full bg-clay" />
              No mês até aqui: {formatCurrency(cumulative[focused])}
            </p>
            {hasPrevious && focused < previousCumulative.length && (
              <p className="flex items-center gap-2 text-mid">
                <span aria-hidden="true" className="h-0.5 w-3 rounded-full bg-faint/60" />
                {capitalize(nomeAnterior)} até o dia {focused + 1}: {formatCurrency(previousCumulative[focused])}
              </p>
            )}
          </Tooltip>
        )}
      </div>

      <Legend
        itens={[
          { nome: nomeAtual, classe: 'bg-clay' },
          ...(hasPrevious ? [{ nome: nomeAnterior, classe: 'bg-faint/55' }] : []),
        ]}
      />

      <table className="sr-only">
        <caption>Dias de {nomeAtual} com venda</caption>
        <tbody>
          {daysWithSales.length === 0 ? (
            <tr>
              <td>Nenhum dia com venda.</td>
            </tr>
          ) : (
            daysWithSales.map(f => (
              <tr key={f.chave}>
                <th scope="row">{dayInWords(f.chave)}</th>
                <td>{ordersAndValue(f.orders, f.revenue)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Caixinha do dia em cima do gráfico, sem sair pelas bordas. */
function Tooltip({ x, largura, children }: { x: number; largura: number; children: React.ReactNode }) {
  const half = Math.min(130, largura / 2);
  return (
    <div
      aria-hidden="true"
      className="border border-mist bg-paper pointer-events-none absolute top-0 z-10 w-max max-w-[260px] -translate-x-1/2 -translate-y-[calc(100%+6px)] rounded-xl px-3.5 py-2.5 text-[14px] leading-snug shadow-card-hover"
      style={{ left: Math.min(largura - half, Math.max(half, x)) }}
    >
      {children}
    </div>
  );
}

/** Legenda: o traço com a cor de cada linha e o nome ao lado. */
export function Legend({ itens }: { itens: Array<{ nome: string; classe: string; barra?: boolean }> }) {
  if (itens.length < 2) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[14px] text-mid sm:text-[13px]">
      {itens.map(i => (
        <li key={i.nome} className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`${i.barra ? 'h-3 w-2.5 rounded-sm' : 'h-0.5 w-4 rounded-full'} ${i.classe}`}
          />
          {capitalize(i.nome)}
        </li>
      ))}
    </ul>
  );
}
