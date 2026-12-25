'use client';
import { useState } from 'react';

import { SalesSkeleton } from '@/components/panel/PanelAreaSkeletons';
import { Rolling } from '@/components/ui/Rolling';
import { usePeriodSales } from '@/lib/hooks/usePeriodSales';
import {
  shiftPeriod,
  isYearPeriod,
  ordersInPeriod,
  latestSale,
  salesBySlice,
  type Period,
} from '@/lib/orders/periodSales';
import { salesSummary, type SalesSummary } from '@/lib/orders/report';
import { plural } from '@/lib/shared/plural';
import { formatCurrency } from '@/lib/utils/format';
import type { Order } from '@/types';

import { MonthChart } from './MonthChart';
import { Highlights } from './SalesHighlights';
import { comparisonPhrase, capitalize, monthName, periodName, periodTitle } from './texts';
import { YearChart } from './YearChart';

interface Props {
  /** Pedidos pagos do mês de hoje, ao vivo (a consulta que a página mantém). */
  aoVivo: Order[];
  /** Dia de hoje em Brasília (AAAA-MM-DD). */
  dia: string;
  /** Vendas de hoje, já contadas pela página. */
  hoje: SalesSummary;
}

/**
 * Vendas no Início: quanto vendeu no mês (ou no ano), comparado com o
 * período anterior, num gráfico simples e em frases. Feito para o mês com
 * pouca ou nenhuma venda, que é o comum: o vazio ainda diz algo útil.
 */
export function SalesPanel({ aoVivo, dia, hoje }: Props) {
  const currentMonth = dia.slice(0, 7);
  const currentYear = dia.slice(0, 4);
  const v = usePeriodSales(aoVivo, currentMonth);

  // De que lado o período novo entra: o anterior vem da esquerda.
  const [direction, setDirection] = useState({ periodo: v.dados?.periodo, lado: 0 });
  if (v.dados && direction.periodo !== v.dados.periodo) {
    setDirection({ periodo: v.dados.periodo, lado: direction.periodo && v.dados.periodo < direction.periodo ? -1 : 1 });
  }

  if (!v.dados && v.erro) {
    return (
      <section aria-labelledby="inicio-vendas" className="mb-8">
        <h2 id="inicio-vendas" className="font-display mb-3 text-lg font-normal text-ink">
          Vendas
        </h2>
        <div role="alert" className="panel-card panel-empty">
          <p className="text-[16px] text-ink">Não deu para carregar as vendas agora.</p>
          <button
            type="button"
            onClick={v.tentarDeNovo}
            className="btn-outline mt-4 min-h-12 !rounded-full px-5 text-[15px]"
          >
            Tentar de novo
          </button>
        </div>
      </section>
    );
  }
  if (!v.dados) return <SalesSkeleton />;

  const { periodo } = v.dados;
  const isYear = isYearPeriod(periodo);
  const isCurrent = periodo === (isYear ? currentYear : currentMonth);
  const currentOrders = ordersInPeriod(v.dados.atual, periodo);
  const summary = salesSummary(currentOrders);
  const slices = salesBySlice(currentOrders, periodo);
  const previous = shiftPeriod(periodo, -1);
  const previousSlices = salesBySlice(ordersInPeriod(v.dados.anterior, previous), previous);
  const lastYear = v.dados.anoPassado && salesSummary(ordersInPeriod(v.dados.anoPassado, shiftPeriod(periodo, -12)));
  const comparison = comparisonPhrase({
    periodo,
    ehAtual: isCurrent,
    hoje: dia,
    total: summary.revenue,
    anterior: previousSlices,
    anoPassado: lastYear,
  });

  // Até onde dá para andar: do mês da primeira venda até hoje.
  const first = v.mesDoPrimeiroPagamento;
  const noSalesYet = first === null && aoVivo.length === 0;
  const currentPeriod = isYear ? currentYear : currentMonth;
  const canGoBack = !!first && v.pedido > (isYear ? first.slice(0, 4) : first);
  const canGoForward = v.pedido < currentPeriod;

  const lastSale = latestSale([...aoVivo, ...v.ultimosPagos]);
  const todayIndex = isYear ? Number(dia.slice(5, 7)) - 1 : Number(dia.slice(8, 10)) - 1;
  const lastIndex = isCurrent ? todayIndex : slices.length - 1;

  return (
    <section aria-labelledby="inicio-vendas" className="mb-8">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="inicio-vendas" className="font-display text-lg font-normal text-ink">
          Vendas
        </h2>
        {!noSalesYet && (
          <div
            role="group"
            aria-label="Ver vendas por"
            className="border flex rounded-xl border-mist/70 bg-warm/70 p-1"
          >
            {(
              [
                ['Mês', false],
                ['Ano', true],
              ] as const
            ).map(([label, byYear]) => (
              <button
                key={label}
                type="button"
                aria-pressed={isYearPeriod(v.pedido) === byYear}
                onClick={() =>
                  v.irPara(
                    byYear
                      ? v.pedido.slice(0, 4)
                      : v.pedido.slice(0, 4) === currentYear
                        ? currentMonth
                        : `${v.pedido.slice(0, 4)}-12`,
                  )
                }
                className="min-h-12 rounded-lg px-4 text-[15px] font-semibold transition-colors duration-150 aria-pressed:bg-paper aria-pressed:text-ink aria-pressed:shadow-card aria-[pressed=false]:text-mid aria-[pressed=false]:hover:text-ink sm:min-h-8 sm:text-[13px]"
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div
        className={`grid gap-4 transition-opacity duration-200 lg:grid-cols-[minmax(0,1fr)_22rem] ${v.carregando ? 'opacity-60' : ''}`}
        aria-busy={v.carregando}
      >
        <div className="panel-card min-w-0 p-5 sm:p-6">
          {!noSalesYet && (
            <div className="-mx-2 -mt-2 mb-3 flex flex-wrap items-center gap-x-1">
              <PeriodArrow lado="antes" destino={shiftPeriod(v.pedido, -1)} ativo={canGoBack} irPara={v.irPara} />
              <p
                aria-live="polite"
                className="min-w-0 flex-1 truncate text-center text-[16px] font-semibold text-ink sm:flex-none sm:px-2"
              >
                {capitalize(periodName(v.pedido))}
              </p>
              <PeriodArrow lado="depois" destino={shiftPeriod(v.pedido, 1)} ativo={canGoForward} irPara={v.irPara} />
              {v.pedido !== currentPeriod && (
                <button
                  type="button"
                  onClick={() => v.irPara(currentPeriod)}
                  className="min-h-12 w-full rounded-lg px-2 text-[15px] font-semibold text-clay hover:text-clay-d sm:ml-auto sm:w-auto sm:text-[14px]"
                >
                  Voltar para {isYear ? 'este ano' : 'este mês'}
                </button>
              )}
            </div>
          )}

          {v.erro && (
            <p
              role="alert"
              className="mb-3 flex flex-wrap items-center gap-x-3 rounded-xl bg-warm px-4 py-2.5 text-[15px] text-ink"
            >
              Não deu para abrir {periodName(v.pedido)} agora.
              <button
                type="button"
                onClick={v.tentarDeNovo}
                className="min-h-12 font-semibold text-clay hover:text-clay-d"
              >
                Tentar de novo
              </button>
            </p>
          )}

          <div
            key={periodo}
            className={`transition-[opacity,translate] duration-200 ease-out starting:opacity-0 motion-reduce:starting:translate-x-0 ${direction.lado < 0 ? 'starting:-translate-x-2' : 'starting:translate-x-2'}`}
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <p className="text-[15px] text-mid">{periodTitle(periodo, isCurrent)}</p>
                {summary.revenue > 0 ? (
                  <p className="font-display mt-1 text-[44px] leading-none text-ink sm:text-[56px]">
                    <Rolling value={summary.revenue}>
                      <Amount centavos={summary.revenue} />
                    </Rolling>
                  </p>
                ) : (
                  <p className="font-display mt-2 text-[30px] leading-tight text-ink sm:text-[36px]">
                    {noSalesYet ? 'A primeira venda aparece aqui' : isCurrent ? 'Nenhuma venda ainda' : 'Nenhuma venda'}
                  </p>
                )}
                <p className="mt-3 max-w-xl text-[16px] leading-relaxed text-mid">
                  {summary.orders > 0 && (
                    <span className="text-ink">{plural(summary.orders, 'pedido pago', 'pedidos pagos')}. </span>
                  )}
                  {noSalesYet
                    ? 'Assim que alguém pagar um pedido, o valor entra aqui na hora, com o gráfico do mês.'
                    : comparison}
                </p>
              </div>
              {isCurrent && !isYear && summary.revenue > 0 && (
                <div className="flex shrink-0 items-baseline justify-between gap-3 border-t border-mist/70 pt-3 sm:block sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5 sm:text-right">
                  <p className="text-[15px] text-mid">Hoje</p>
                  <p className="text-right">
                    <span className="font-display block text-[22px] leading-tight text-ink">
                      {hoje.revenue > 0 ? (
                        <Rolling value={hoje.revenue}>{formatCurrency(hoje.revenue)}</Rolling>
                      ) : (
                        'Nenhuma ainda'
                      )}
                    </span>
                    {hoje.orders > 0 && (
                      <span className="block text-[14px] text-mid">{plural(hoje.orders, 'pedido', 'pedidos')}</span>
                    )}
                  </p>
                </div>
              )}
            </div>

            <div className="mt-8">
              {isYear ? (
                <YearChart
                  fatias={slices}
                  anterior={previousSlices}
                  ano={periodo}
                  ultimo={lastIndex}
                  onAbrirMes={v.irPara}
                />
              ) : (
                <MonthChart
                  fatias={slices}
                  anterior={previousSlices}
                  nomeAtual={monthName(periodo)}
                  nomeAnterior={monthName(previous)}
                  ultimo={lastIndex}
                  hoje={isCurrent ? todayIndex : null}
                />
              )}
            </div>
          </div>
        </div>

        <aside
          key={`lado-${periodo}`}
          aria-label={`Destaques de ${periodName(periodo)}`}
          className="panel-card min-w-0 self-start transition-opacity duration-200 starting:opacity-0"
        >
          <Highlights
            pedidos={currentOrders}
            fatias={slices}
            resumo={summary}
            periodo={periodo}
            ehAtual={isCurrent}
            ultima={lastSale}
            dia={dia}
            // Sem venda no período anterior, a frase de cima já usa o ano passado.
            anoPassado={previousSlices.some(f => f.revenue > 0) ? lastYear : null}
          />
        </aside>
      </div>
    </section>
  );
}

/** "R$ 1.240" grande e ",00" menor: os centavos importam menos. */
function Amount({ centavos }: { centavos: number }) {
  const text = formatCurrency(centavos);
  const comma = text.lastIndexOf(',');
  return (
    <>
      {text.slice(0, comma)}
      <span className="align-[0.62em] text-[0.5em]">{text.slice(comma)}</span>
    </>
  );
}

function PeriodArrow({
  lado,
  destino,
  ativo,
  irPara,
}: {
  lado: 'antes' | 'depois';
  destino: Period;
  ativo: boolean;
  irPara: (p: Period) => void;
}) {
  return (
    <button
      type="button"
      disabled={!ativo}
      onClick={() => irPara(destino)}
      aria-label={`Ver ${periodName(destino)}`}
      className="inline-flex size-12 shrink-0 items-center justify-center rounded-full text-mid transition-[background-color,color,scale] duration-150 enabled:hover:bg-warm enabled:hover:text-ink enabled:active:scale-95 disabled:opacity-30"
    >
      <svg
        aria-hidden="true"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={lado === 'antes' ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6'} />
      </svg>
    </button>
  );
}
