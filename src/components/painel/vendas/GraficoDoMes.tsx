'use client';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import { acumulado, type Fatia } from '@/lib/orders/vendasPeriodo';
import { formatCurrency } from '@/lib/utils/format';

import { topoDaEscala, reaisCurto } from './grafico';
import { diaPorExtenso, maiuscula, pedidosEValor } from './textos';

interface Props {
  fatias: Fatia[];
  anterior: Fatia[];
  nomeAtual: string;
  nomeAnterior: string;
  /** Índice do último dia que já aconteceu (hoje, no mês de hoje). */
  ultimo: number;
  /** Índice de hoje, para marcar no eixo; null em mês fechado. */
  hoje: number | null;
}

const ALTURA = 220;
const TOPO = 28;
const BASE = 28;
const DIREITA = 10;

/**
 * Quanto o mês já vendeu, dia a dia, somando: a linha sobe a cada venda e
 * cada ponto é um dia com venda. O mês anterior fica numa linha clara, na
 * mesma escala, para comparar o ritmo. Com poucas vendas (o caso comum)
 * continua legível: degraus em vez de barras soltas quase vazias.
 *
 * Toque, mouse ou setas do teclado mostram o dia em palavras.
 */
export function GraficoDoMes({ fatias, anterior, nomeAtual, nomeAnterior, ultimo, hoje }: Props) {
  const caixa = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(0);
  const [foco, setFoco] = useState<number | null>(null);

  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const medir = new ResizeObserver(([e]) => setLargura(Math.round(e.contentRect.width)));
    medir.observe(el);
    return () => medir.disconnect();
  }, []);

  const n = fatias.length;
  const soma = acumulado(fatias).slice(0, ultimo + 1);
  const somaAnterior = acumulado(anterior).slice(0, n);
  const topo = topoDaEscala(Math.max(soma.at(-1) ?? 0, somaAnterior.at(-1) ?? 0));
  const passo = (largura - DIREITA) / Math.max(1, n - 1);
  const x = (i: number) => i * passo;
  const y = (v: number) => TOPO + (ALTURA - TOPO - BASE) * (1 - v / topo);
  const linha = (vs: number[]) => vs.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const area = soma.length ? `${linha(soma)}L${x(soma.length - 1).toFixed(1)},${y(0)}L0,${y(0)}Z` : '';
  const total = soma.at(-1) ?? 0;
  const temAnterior = (somaAnterior.at(-1) ?? 0) > 0;
  // Nada nos dois meses: sem escala de mentira, só a linha de base e o recado.
  const vazio = total === 0 && !temAnterior;

  // Rótulos do eixo: dia 1, a cada 10 dias, o último e "hoje" (os perto
  // de hoje saem para não encostar).
  const marcas = [0, 9, 19, n - 1].filter(i => hoje === null || Math.abs(i - hoje) > 2);

  const escolher = (clientX: number) => {
    const el = caixa.current;
    if (!el) return;
    const i = Math.round((clientX - el.getBoundingClientRect().left) / passo);
    setFoco(Math.min(ultimo, Math.max(0, i)));
  };
  const teclas = (e: KeyboardEvent) => {
    const atual = foco ?? ultimo;
    const proximo = { ArrowLeft: atual - 1, ArrowRight: atual + 1, Home: 0, End: ultimo }[e.key];
    if (proximo === undefined) return;
    e.preventDefault();
    setFoco(Math.min(ultimo, Math.max(0, proximo)));
  };

  const textoDoDia = (i: number) => {
    const f = fatias[i];
    const partes = [
      `${maiuscula(diaPorExtenso(f.chave))}: ${pedidosEValor(f.orders, f.revenue)}.`,
      `No mês até aqui: ${formatCurrency(soma[i])}.`,
    ];
    if (temAnterior && i < somaAnterior.length) {
      partes.push(`${maiuscula(nomeAnterior)} até o dia ${i + 1}: ${formatCurrency(somaAnterior[i])}.`);
    }
    return partes.join(' ');
  };
  const diasComVenda = fatias.slice(0, ultimo + 1).filter(f => f.revenue > 0);

  return (
    <div>
      <div
        ref={caixa}
        role="slider"
        tabIndex={0}
        aria-label={`Vendas de ${nomeAtual}, dia a dia`}
        aria-valuemin={1}
        aria-valuemax={ultimo + 1}
        aria-valuenow={(foco ?? ultimo) + 1}
        aria-valuetext={textoDoDia(foco ?? ultimo)}
        onKeyDown={teclas}
        onFocus={() => setFoco(f => f ?? ultimo)}
        onBlur={() => setFoco(null)}
        onPointerDown={(e: PointerEvent) => escolher(e.clientX)}
        onPointerMove={(e: PointerEvent) => (e.pointerType === 'mouse' || e.buttons) && escolher(e.clientX)}
        onPointerLeave={(e: PointerEvent) => e.pointerType === 'mouse' && setFoco(null)}
        className="relative touch-pan-y rounded-lg outline-offset-4 select-none"
        style={{ height: ALTURA }}
      >
        {largura > 0 && (
          <svg width={largura} height={ALTURA} aria-hidden="true" className="block overflow-visible">
            {!vazio &&
              [topo, topo / 2].map(v => (
                <g key={v}>
                  <line x1={0} x2={largura} y1={y(v)} y2={y(v)} className="stroke-mist" strokeWidth={1} />
                  <text x={0} y={y(v) - 6} className="fill-faint text-[12px]">
                    {reaisCurto(v)}
                  </text>
                </g>
              ))}
            <line x1={0} x2={largura} y1={y(0)} y2={y(0)} className="stroke-mist-d" strokeWidth={1} />

            {temAnterior && (
              <path
                d={linha(somaAnterior)}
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
                  d={linha(soma)}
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
                      cy={y(soma[i])}
                      r={4}
                      className="fill-clay stroke-paper"
                      strokeWidth={2}
                    />
                  ),
              )}

            {hoje !== null && (
              <line x1={x(hoje)} x2={x(hoje)} y1={y(0)} y2={y(0) + 5} className="stroke-clay" strokeWidth={1.5} />
            )}
            {marcas.map(i => (
              <text
                key={i}
                x={x(i)}
                y={ALTURA - 6}
                textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}
                className="fill-faint text-[12px]"
              >
                {i + 1}
              </text>
            ))}
            {hoje !== null && (
              <text
                x={x(hoje)}
                y={ALTURA - 6}
                textAnchor={hoje > n - 3 ? 'end' : 'middle'}
                className="fill-clay text-[12px] font-semibold"
              >
                hoje
              </text>
            )}

            {vazio && (
              <text x={largura / 2} y={y(topo / 4)} textAnchor="middle" className="fill-faint text-[14px]">
                Cada venda faz a linha subir.
              </text>
            )}

            {foco !== null && (
              <g>
                <line x1={x(foco)} x2={x(foco)} y1={TOPO - 8} y2={y(0)} className="stroke-ink/25" strokeWidth={1} />
                {temAnterior && foco < somaAnterior.length && (
                  <circle
                    cx={x(foco)}
                    cy={y(somaAnterior[foco])}
                    r={4}
                    className="fill-faint stroke-paper"
                    strokeWidth={2}
                  />
                )}
                <circle cx={x(foco)} cy={y(soma[foco])} r={5} className="fill-clay stroke-paper" strokeWidth={2} />
              </g>
            )}
          </svg>
        )}

        {foco !== null && largura > 0 && (
          <Dica x={x(foco)} largura={largura}>
            <p className="font-semibold text-ink">{maiuscula(diaPorExtenso(fatias[foco].chave))}</p>
            <p className="text-ink">{maiuscula(pedidosEValor(fatias[foco].orders, fatias[foco].revenue))}</p>
            <p className="mt-1 flex items-center gap-2 text-mid">
              <span aria-hidden="true" className="h-0.5 w-3 rounded-full bg-clay" />
              No mês até aqui: {formatCurrency(soma[foco])}
            </p>
            {temAnterior && foco < somaAnterior.length && (
              <p className="flex items-center gap-2 text-mid">
                <span aria-hidden="true" className="h-0.5 w-3 rounded-full bg-faint/60" />
                {maiuscula(nomeAnterior)} até o dia {foco + 1}: {formatCurrency(somaAnterior[foco])}
              </p>
            )}
          </Dica>
        )}
      </div>

      <Legenda
        itens={[
          { nome: nomeAtual, classe: 'bg-clay' },
          ...(temAnterior ? [{ nome: nomeAnterior, classe: 'bg-faint/55' }] : []),
        ]}
      />

      <table className="sr-only">
        <caption>Dias de {nomeAtual} com venda</caption>
        <tbody>
          {diasComVenda.length === 0 ? (
            <tr>
              <td>Nenhum dia com venda.</td>
            </tr>
          ) : (
            diasComVenda.map(f => (
              <tr key={f.chave}>
                <th scope="row">{diaPorExtenso(f.chave)}</th>
                <td>{pedidosEValor(f.orders, f.revenue)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Caixinha do dia em cima do gráfico, sem sair pelas bordas. */
export function Dica({ x, largura, children }: { x: number; largura: number; children: React.ReactNode }) {
  const meia = Math.min(130, largura / 2);
  return (
    <div
      aria-hidden="true"
      className="border border-mist bg-paper pointer-events-none absolute top-0 z-10 w-max max-w-[260px] -translate-x-1/2 -translate-y-[calc(100%+6px)] rounded-xl px-3.5 py-2.5 text-[14px] leading-snug shadow-card-hover"
      style={{ left: Math.min(largura - meia, Math.max(meia, x)) }}
    >
      {children}
    </div>
  );
}

/** Legenda: o traço com a cor de cada linha e o nome ao lado. */
export function Legenda({ itens }: { itens: Array<{ nome: string; classe: string; barra?: boolean }> }) {
  if (itens.length < 2) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[14px] text-mid sm:text-[13px]">
      {itens.map(i => (
        <li key={i.nome} className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`${i.barra ? 'h-3 w-2.5 rounded-sm' : 'h-0.5 w-4 rounded-full'} ${i.classe}`}
          />
          {maiuscula(i.nome)}
        </li>
      ))}
    </ul>
  );
}
