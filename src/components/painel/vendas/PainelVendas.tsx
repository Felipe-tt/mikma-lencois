'use client';
import Link from 'next/link';
import { useState } from 'react';

import { SalesSkeleton } from '@/components/painel/PainelAreaSkeletons';
import { IconArrowRight, IconCalendar, IconCard, IconProducts, IconReceipt } from '@/components/ui/Icon';
import { Rolling } from '@/components/ui/Rolling';
import { Thumb } from '@/components/ui/Thumb';
import { useVendasDoPeriodo } from '@/lib/hooks/useVendasDoPeriodo';
import { msDaVenda, resumoVendas, type ResumoVendas } from '@/lib/orders/relatorio';
import {
  deslocarPeriodo,
  diasEntre,
  ehAno,
  formasDePagamento,
  melhorFatia,
  pecaMaisVendida,
  pedidosDoPeriodo,
  ultimaVenda,
  vendasPorFatia,
  type Periodo,
} from '@/lib/orders/vendasPeriodo';
import { plural } from '@/lib/shared/plural';
import { diaBr, formatCurrency } from '@/lib/utils/format';
import type { Order } from '@/types';

import { YearChart } from './GraficoDoAno';
import { MonthChart } from './GraficoDoMes';
import {
  dayInWords,
  comparisonPhrase,
  howLongAgo,
  capitalize,
  monthName,
  periodName,
  ordersAndValue,
  periodTitle,
} from './textos';

const STORE_LINK = process.env.NEXT_PUBLIC_APP_URL || 'https://mikma.com.br';
const WHATSAPP = `https://wa.me/?text=${encodeURIComponent(`Oi! Os lençóis da Mikma estão aqui, se quiser dar uma olhada: ${STORE_LINK}`)}`;

interface Props {
  /** Pedidos pagos do mês de hoje, ao vivo (a consulta que a página mantém). */
  aoVivo: Order[];
  /** Dia de hoje em Brasília (AAAA-MM-DD). */
  dia: string;
  /** Vendas de hoje, já contadas pela página. */
  hoje: ResumoVendas;
}

/**
 * Vendas no Início: quanto vendeu no mês (ou no ano), comparado com o
 * período anterior, num gráfico simples e em frases. Feito para o mês com
 * pouca ou nenhuma venda, que é o comum: o vazio ainda diz algo útil.
 */
export function SalesPanel({ aoVivo, dia, hoje }: Props) {
  const currentMonth = dia.slice(0, 7);
  const currentYear = dia.slice(0, 4);
  const v = useVendasDoPeriodo(aoVivo, currentMonth);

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
            className="btn-outline mt-4 min-h-11 !rounded-full px-5 text-[15px]"
          >
            Tentar de novo
          </button>
        </div>
      </section>
    );
  }
  if (!v.dados) return <SalesSkeleton />;

  const { periodo } = v.dados;
  const isYear = ehAno(periodo);
  const isCurrent = periodo === (isYear ? currentYear : currentMonth);
  const currentOrders = pedidosDoPeriodo(v.dados.atual, periodo);
  const summary = resumoVendas(currentOrders);
  const slices = vendasPorFatia(currentOrders, periodo);
  const previous = deslocarPeriodo(periodo, -1);
  const previousSlices = vendasPorFatia(pedidosDoPeriodo(v.dados.anterior, previous), previous);
  const lastYear =
    v.dados.anoPassado && resumoVendas(pedidosDoPeriodo(v.dados.anoPassado, deslocarPeriodo(periodo, -12)));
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

  const lastSale = ultimaVenda([...aoVivo, ...v.ultimosPagos]);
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
                aria-pressed={ehAno(v.pedido) === byYear}
                onClick={() =>
                  v.irPara(
                    byYear
                      ? v.pedido.slice(0, 4)
                      : v.pedido.slice(0, 4) === currentYear
                        ? currentMonth
                        : `${v.pedido.slice(0, 4)}-12`,
                  )
                }
                className="min-h-10 rounded-lg px-4 text-[15px] font-semibold transition-colors duration-150 aria-pressed:bg-paper aria-pressed:text-ink aria-pressed:shadow-card aria-[pressed=false]:text-mid aria-[pressed=false]:hover:text-ink sm:min-h-8 sm:text-[13px]"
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
              <PeriodArrow lado="antes" destino={deslocarPeriodo(v.pedido, -1)} ativo={canGoBack} irPara={v.irPara} />
              <p
                aria-live="polite"
                className="min-w-0 flex-1 truncate text-center text-[16px] font-semibold text-ink sm:flex-none sm:px-2"
              >
                {capitalize(periodName(v.pedido))}
              </p>
              <PeriodArrow
                lado="depois"
                destino={deslocarPeriodo(v.pedido, 1)}
                ativo={canGoForward}
                irPara={v.irPara}
              />
              {v.pedido !== currentPeriod && (
                <button
                  type="button"
                  onClick={() => v.irPara(currentPeriod)}
                  className="min-h-11 w-full rounded-lg px-2 text-[15px] font-semibold text-clay hover:text-clay-d sm:ml-auto sm:w-auto sm:text-[14px]"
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
                className="min-h-11 font-semibold text-clay hover:text-clay-d"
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
  destino: Periodo;
  ativo: boolean;
  irPara: (p: Periodo) => void;
}) {
  return (
    <button
      type="button"
      disabled={!ativo}
      onClick={() => irPara(destino)}
      aria-label={`Ver ${periodName(destino)}`}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-mid transition-[background-color,color,scale] duration-150 enabled:hover:bg-warm enabled:hover:text-ink enabled:active:scale-95 disabled:opacity-30"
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

interface HighlightsProps {
  pedidos: Order[];
  fatias: ReturnType<typeof vendasPorFatia>;
  resumo: ResumoVendas;
  periodo: Periodo;
  ehAtual: boolean;
  ultima: Order | null;
  dia: string;
  anoPassado: ResumoVendas | null;
}

/**
 * Coluna dos destaques, cada um com uma frase: a peça que mais saiu, o
 * melhor dia, a média e como pagaram. Com pouca venda, entram os dados que
 * ainda ajudam: a última venda, o mesmo mês do ano passado e uma dica.
 */
function Highlights({ pedidos, fatias, resumo, periodo, ehAtual, ultima, dia, anoPassado }: HighlightsProps) {
  const isYear = ehAno(periodo);
  const topPiece = pecaMaisVendida(pedidos);
  const daysWithSales = fatias.filter(f => f.orders > 0).length;
  const best = daysWithSales >= 2 ? melhorFatia(fatias) : null;
  const payment = resumo.orders >= 2 ? formasDePagamento(pedidos) : null;
  const few = resumo.orders < 3;
  const daysSinceLast = ultima ? diasEntre(new Date(msDaVenda(ultima)), new Date(`${dia}T12:00:00-03:00`)) : null;
  const periodLabel = periodName(periodo, !ehAtual);

  return (
    <>
      <h3 className="font-display px-5 pt-5 pb-1 text-[17px] text-ink">
        {resumo.orders > 0 ? `Destaques de ${periodLabel}` : 'Para você saber'}
      </h3>
      <ul className="divide-y divide-mist/70">
        {topPiece && (
          <Item
            icone={
              topPiece.image ? (
                <span className="relative block size-12 overflow-hidden rounded-xl bg-warm">
                  <Thumb src={topPiece.image} alt="" sizes="48px" />
                </span>
              ) : (
                <RoundIcon>
                  <IconProducts size={18} />
                </RoundIcon>
              )
            }
            rotulo="A peça que mais saiu"
            titulo={topPiece.name}
            frase={`${plural(topPiece.qty, 'unidade vendida', 'unidades vendidas')}, ${formatCurrency(topPiece.revenue)}.`}
          />
        )}
        {best && (
          <Item
            icone={
              <RoundIcon>
                <IconCalendar size={18} />
              </RoundIcon>
            }
            rotulo={isYear ? 'O melhor mês' : 'O melhor dia'}
            titulo={isYear ? capitalize(monthName(best.chave)) : capitalize(dayInWords(best.chave))}
            frase={`${capitalize(ordersAndValue(best.orders, best.revenue))}.`}
          />
        )}
        {resumo.orders >= 2 && (
          <Item
            icone={
              <RoundIcon>
                <IconReceipt size={18} />
              </RoundIcon>
            }
            rotulo="Média por pedido"
            titulo={formatCurrency(resumo.avgTicket)}
            frase="É quanto cada cliente gastou, em média."
          />
        )}
        {payment && (
          <Item
            icone={
              <RoundIcon>
                <IconCard size={18} />
              </RoundIcon>
            }
            rotulo="Como pagaram"
            titulo={[payment.pix && `${payment.pix} no PIX`, payment.cartao && `${payment.cartao} no cartão`]
              .filter(Boolean)
              .join(', ')}
            frase={
              payment.cartao === 0
                ? 'Todos pagaram no PIX.'
                : payment.pix === 0
                  ? 'Todos pagaram no cartão.'
                  : payment.pix >= payment.cartao
                    ? 'A maioria preferiu o PIX.'
                    : 'A maioria preferiu o cartão.'
            }
            extra={
              payment.pix > 0 &&
              payment.cartao > 0 && (
                <span aria-hidden="true" className="mt-2 flex h-2 gap-0.5 overflow-hidden rounded-full">
                  <span className="rounded-full bg-clay" style={{ flex: payment.pix }} />
                  <span className="rounded-full bg-faint/40" style={{ flex: payment.cartao }} />
                </span>
              )
            }
          />
        )}

        {few && ultima && daysSinceLast !== null && (ehAtual || resumo.orders === 0) && (
          <li>
            <Link href={`/painel/pedidos/${ultima.id}`} className="panel-row group flex items-center gap-3.5 !py-4">
              <RoundIcon>
                <IconProducts size={18} />
              </RoundIcon>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] text-mid">A última venda</span>
                <span className="block text-[16px] font-semibold text-ink">
                  {capitalize(howLongAgo(daysSinceLast))}
                  {daysSinceLast > 1 ? `, em ${dayInWords(diaBr(new Date(msDaVenda(ultima))), false)}` : ''}
                </span>
                <span className="block truncate text-[15px] text-mid">
                  {ultima.items[0]?.productName}
                  {ultima.items.length > 1 ? ` e mais ${plural(ultima.items.length - 1, 'peça', 'peças')}` : ''},{' '}
                  {formatCurrency(ultima.totalCents)}
                </span>
              </span>
              <IconArrowRight
                size={16}
                className="shrink-0 text-faint transition-transform duration-150 group-hover:translate-x-0.5"
              />
            </Link>
          </li>
        )}
        {few && anoPassado && anoPassado.orders > 0 && !isYear && (
          <Item
            icone={
              <RoundIcon>
                <IconCalendar size={18} />
              </RoundIcon>
            }
            rotulo="Um ano atrás"
            titulo={`${capitalize(periodName(deslocarPeriodo(periodo, -12)))}: ${formatCurrency(anoPassado.revenue)}`}
            frase={`${anoPassado.orders === 1 ? 'Foi 1 pedido' : `Foram ${anoPassado.orders} pedidos`} nesse mês.`}
          />
        )}
        {few && ehAtual && (
          <li className="px-5 py-4">
            <p className="text-[14px] text-mid">Uma ideia</p>
            <p className="mt-0.5 text-[16px] leading-snug text-ink">
              Mande o link da loja para quem já comprou. Cliente antiga costuma voltar.
            </p>
            <a
              href={WHATSAPP}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-outline mt-3 inline-flex min-h-11 items-center gap-2 !rounded-full px-4 text-[15px]"
            >
              Mandar no WhatsApp
              <IconArrowRight size={15} />
            </a>
          </li>
        )}
        {!topPiece && !(few && ehAtual) && !(few && ultima) && (
          <li className="px-5 py-4 text-[15px] text-mid">Nenhuma venda em {periodName(periodo)}.</li>
        )}
      </ul>
    </>
  );
}

function RoundIcon({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-xl bg-warm text-mid">
      {children}
    </span>
  );
}

function Item({
  icone,
  rotulo,
  titulo,
  frase,
  extra,
}: {
  icone: React.ReactNode;
  rotulo: string;
  titulo: string;
  frase: string;
  extra?: React.ReactNode;
}) {
  return (
    <li className="flex items-start gap-3.5 px-5 py-4">
      <span className="shrink-0">{icone}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] text-mid">{rotulo}</span>
        <span className="block text-[16px] leading-snug font-semibold text-ink">{titulo}</span>
        <span className="block text-[15px] leading-snug text-mid">{frase}</span>
        {extra}
      </span>
    </li>
  );
}
