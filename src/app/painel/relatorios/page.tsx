'use client';

import { collection, query, where, orderBy, getDocs, Timestamp } from 'firebase/firestore';
import { useCallback, useEffect, useRef, useState } from 'react';

import { IconMoney, IconBox, IconReceipt, IconTrophy, IconTruck, IconReports, IconAlert } from '@/components/ui/Icon';
import { carrierNameVendor, type CarrierKey } from '@/lib/carriers';
import { downloadBlob } from '@/lib/download';
import { db } from '@/lib/firebase/db';
import { refundedCents } from '@/lib/orders/refunded';
import {
  csvCell,
  ehTeste,
  intervaloDoPeriodoBr,
  msDaVenda,
  nomeDoMesBr,
  partesDoPedido,
  resumoVendas,
  STATUS_PAGOS,
  type PeriodoRelatorio,
  type ResumoVendas,
} from '@/lib/orders/relatorio';
import { plural } from '@/lib/plural';
import { diaBr, formatCurrency, formatTsDateTime } from '@/lib/utils/format';
import type { Order } from '@/types';

type Period = PeriodoRelatorio;
// Faturamento separado (produtos, frete, descontos): frete é repassado à
// transportadora, então "Faturamento" sozinho fazia a loja parecer vender
// mais do que vende.
type Stats = ResumoVendas & {
  rows: Order[];
  byCarrier: Array<{ name: string; count: number }>;
};

// "Este mês" abre primeiro: é a conta que a loja faz (quanto vendeu no mês),
// a mesma do Início. No celular os meses ficam numa linha e os dias na outra.
const PERIODS: Array<{ id: Period; label: string; arquivo: string; span: string }> = [
  { id: 'mes', label: 'Este mês', arquivo: 'este-mes', span: 'col-span-3' },
  { id: 'mesPassado', label: 'Mês passado', arquivo: 'mes-passado', span: 'col-span-3' },
  { id: '7d', label: '7 dias', arquivo: '7-dias', span: 'col-span-2' },
  { id: '30d', label: '30 dias', arquivo: '30-dias', span: 'col-span-2' },
  { id: '90d', label: '90 dias', arquivo: '90-dias', span: 'col-span-2' },
];

/** "em dezembro, até hoje", "em novembro", "nos últimos 7 dias". */
function fraseDoPeriodo(p: Period): string {
  const { inicio } = intervaloDoPeriodoBr(p);
  if (p === 'mes') return `em ${nomeDoMesBr(inicio)}, até hoje`;
  if (p === 'mesPassado') return `em ${nomeDoMesBr(inicio)}`;
  return `nos últimos ${PERIODS.find(x => x.id === p)!.label}`;
}

const chosenCarrier = (o: Order) =>
  (o as Order & { selectedShipping?: { carrier?: string } }).selectedShipping?.carrier;

const STATUS_PT: Record<string, string> = {
  paid: 'Pago',
  preparing: 'Separando',
  shipped: 'Enviado',
  delivered: 'Entregue',
};

// CSV no formato que o Excel brasileiro abre direto: ";" como separador,
// vírgula decimal e BOM pra acentuação.
function exportCsv(rows: Order[], arquivo: string) {
  const money = (c: number) => (c / 100).toFixed(2).replace('.', ',');
  const cell = csvCell;
  const header = [
    'Pedido',
    'Pago em',
    'Status',
    'Pagamento',
    'Itens',
    'Produtos (R$)',
    'Frete (R$)',
    'Taxa do cartão (R$)',
    'Desconto (R$)',
    'Total (R$)',
    'Devolvido (R$)',
  ];
  const lines = rows.map(o => {
    const partes = partesDoPedido(o);
    return [
      o.id.slice(-8).toUpperCase(),
      formatTsDateTime(new Date(msDaVenda(o))),
      STATUS_PT[o.status] ?? o.status,
      o.payment?.method === 'card' ? 'Cartão' : 'PIX',
      o.items.map(i => `${i.quantity}x ${i.productName}`).join(' + '),
      money(partes.produtos),
      money(partes.frete),
      money(partes.taxaCartao),
      money(partes.desconto),
      money(o.totalCents),
      money(refundedCents(o)),
    ]
      .map(v => cell(String(v)))
      .join(';');
  });
  const blob = new Blob(['\uFEFF' + [header.join(';'), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  downloadBlob(blob, `vendas-mikma-${arquivo}-${diaBr(new Date())}.csv`);
}

export default function RelatoriosPage() {
  const [period, setPeriod] = useState<Period>('mes');
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Trocar de período rápido (90d -> 7d) podia deixar o botão "7 dias"
  // mostrando os números de 90 dias, se a consulta maior voltasse por
  // último. Cada carga tem um número e só a mais recente atualiza a tela.
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      // Venda conta pelo dia do PAGAMENTO (payment.paidAt, Timestamp), como
      // no Início. Antes o período era pelo createdAt: um PIX gerado no dia
      // 31 e pago no dia 1º caía em meses diferentes nas duas telas.
      // "Mês passado" tem fim: o mesmo campo da ordenação com < usa o
      // mesmo índice, sem índice novo.
      const { inicio, fim } = intervaloDoPeriodoBr(period);
      const pagos = [...STATUS_PAGOS];
      const [porPagamento, antigos] = await Promise.all([
        getDocs(
          query(
            collection(db, 'orders'),
            where('status', 'in', pagos),
            where('payment.paidAt', '>=', Timestamp.fromDate(new Date(inicio))),
            ...(fim ? [where('payment.paidAt', '<', Timestamp.fromDate(new Date(fim)))] : []),
            orderBy('payment.paidAt', 'desc'),
          ),
        ),
        // Pedido pago sem paidAt (não deveria existir) fica de fora da
        // consulta acima: entra pelo createdAt, como antes.
        getDocs(
          query(
            collection(db, 'orders'),
            where('status', 'in', pagos),
            where('createdAt', '>=', inicio),
            ...(fim ? [where('createdAt', '<', fim)] : []),
            orderBy('createdAt', 'desc'),
          ),
        ),
      ]);
      const semPagamento = antigos.docs.filter(d => !(d.get('payment') as { paidAt?: unknown } | undefined)?.paidAt);

      // Pedido de teste (modo de teste do pagamento) não é venda.
      const orders = [...porPagamento.docs, ...semPagamento]
        .map(d => ({ id: d.id, ...d.data() }) as Order)
        .filter(o => !ehTeste(o))
        .sort((a, b) => msDaVenda(b) - msDaVenda(a));

      const carrierMap: Record<string, number> = {};
      for (const order of orders) {
        // carrierName traduz a chave interna (uber_direct, correios_pac)
        // pro nome que a pessoa reconhece. Pedido ainda não despachado usa
        // a escolha do cliente no checkout.
        const key = order.delivery?.carrier ?? chosenCarrier(order);
        const name = key ? carrierNameVendor(key as CarrierKey) : 'Não informado';
        carrierMap[name] = (carrierMap[name] ?? 0) + 1;
      }

      if (requestId !== requestRef.current) return;
      setStats({
        ...resumoVendas(orders),
        rows: orders,
        byCarrier: Object.entries(carrierMap)
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count),
      });
    } catch (err) {
      if (requestId !== requestRef.current) return;
      console.error('[relatorios] falha ao carregar:', err);
      setError('Não foi possível carregar os dados agora.');
      setStats(null);
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [period]);

  // Busca os dados ao abrir (e quando o filtro muda): carregar do servidor é o uso certo de um effect.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const frase = fraseDoPeriodo(period);
  const arquivo = PERIODS.find(p => p.id === period)!.arquivo;

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-normal text-ink">Relatórios</h1>
          <p className="mt-1 text-[15px] text-faint sm:text-[13px]">Como a loja se saiu {frase}.</p>
        </div>
        {stats && stats.orders > 0 && (
          <button
            onClick={() => exportCsv(stats.rows, arquivo)}
            disabled={loading}
            className="btn-outline h-11 !rounded-full px-4 text-[15px] disabled:opacity-50 sm:text-[12px]"
          >
            Baixar planilha
          </button>
        )}
      </div>

      <div
        role="group"
        aria-label="Período do relatório"
        className="border mb-6 grid grid-cols-6 gap-1 rounded-xl border-mist/70 bg-warm/70 p-1 sm:inline-flex sm:items-center"
      >
        {PERIODS.map(p => (
          <button
            key={p.id}
            onClick={() => setPeriod(p.id)}
            aria-pressed={period === p.id}
            className={`${p.span} min-h-11 rounded-lg px-4 py-2 text-[15px] font-semibold transition-colors duration-150 sm:min-h-9 sm:text-[12.5px] ${
              period === p.id ? 'bg-paper text-ink shadow-card' : 'text-mid hover:text-ink'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Trocar o período mantém os números na tela, esmaecidos, até os
          novos chegarem: antes tudo virava esqueleto e a página pulava. */}
      {loading && !stats ? (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[1, 2, 3].map(i => (
              <div key={i} className={`skeleton h-28 rounded-2xl ${i === 1 ? 'col-span-2 sm:col-span-1' : ''}`} />
            ))}
          </div>
          <div className="skeleton h-48 rounded-2xl" />
        </div>
      ) : error ? (
        <div className="panel-card panel-empty">
          <span className="panel-empty-icon">
            <IconAlert size={20} />
          </span>
          <p className="text-[15px] text-mid sm:text-[13px]">{error}</p>
          <button onClick={load} className="btn-outline mt-4 min-h-11 !rounded-full px-5 text-[15px] sm:text-[13px]">
            Tentar de novo
          </button>
        </div>
      ) : !stats ? null : stats.orders === 0 ? (
        <div
          className={`panel-card panel-empty transition-opacity duration-150 ${loading ? 'opacity-50' : ''}`}
          aria-busy={loading}
        >
          <span className="panel-empty-icon">
            <IconReports size={20} />
          </span>
          <p className="text-[15px] font-medium text-ink sm:text-[13px]">Nenhuma venda {frase}</p>
          <p className="mt-1 text-[13px] text-faint sm:text-[12px]">
            Escolha um período maior para ver mais histórico.
          </p>
        </div>
      ) : (
        <div
          className={`flex flex-col gap-4 transition-opacity duration-150 ${loading ? 'opacity-50' : ''}`}
          aria-busy={loading}
        >
          {/* No celular: faturamento na largura toda, pedidos e ticket lado a
              lado (antes eram três cartões de 150px empilhados). */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              // Palavras do dia a dia: "Ticket médio" e "Faturamento" eram
              // termo de gerente, e o rótulo em caixa alta pesava a leitura.
              {
                Icon: IconMoney,
                label: 'Total vendido',
                value: formatCurrency(stats.revenue),
                desc: 'pedidos pagos, menos devoluções',
              },
              { Icon: IconBox, label: 'Pedidos pagos', value: String(stats.orders), desc: 'trocas não entram' },
              {
                Icon: IconReceipt,
                label: 'Média por pedido',
                value: formatCurrency(stats.avgTicket),
                desc: 'quanto cada cliente gastou, em média',
              },
              ...(stats.refundedCents > 0
                ? [
                    {
                      Icon: IconMoney,
                      label: 'Devolvido',
                      value: formatCurrency(stats.refundedCents),
                      desc: 'estornos e devoluções aos clientes',
                    },
                  ]
                : []),
            ].map((k, i) => (
              <div key={k.label} className={`panel-stat min-w-0 ${i === 0 ? 'col-span-2 sm:col-span-1' : ''}`}>
                <span className="panel-stat-icon mb-3">
                  <k.Icon size={17} />
                </span>
                <p className="mb-1.5 text-[15px] font-semibold text-mid sm:text-[13px]">{k.label}</p>
                <p className="font-display text-2xl leading-none text-ink">{k.value}</p>
                <p className="mt-1.5 text-[13px] leading-snug text-faint sm:text-[12px]">{k.desc}</p>
              </div>
            ))}
          </div>

          <section
            className={`panel-card grid grid-cols-1 gap-3 px-5 py-4 sm:gap-6 ${stats.cardFeeCents > 0 ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}
          >
            {[
              { label: 'Produtos', value: stats.productsCents, hint: 'o que a loja vendeu' },
              { label: 'Frete cobrado', value: stats.shippingCents, hint: 'repassado às transportadoras' },
              // Taxa do cartão repassada ao cliente: vai para a operadora.
              ...(stats.cardFeeCents > 0
                ? [{ label: 'Taxa do cartão', value: stats.cardFeeCents, hint: 'repassada à operadora' }]
                : []),
              { label: 'Descontos', value: -stats.discountCents, hint: 'cupons usados' },
            ].map(r => (
              <div key={r.label} className="flex items-baseline justify-between gap-1 sm:flex-col sm:items-start">
                <span className="text-[15px] font-semibold text-faint sm:text-[12px]">{r.label}</span>
                <span className="tabular-nums text-[15px] font-semibold text-ink">
                  {r.value < 0 ? `− ${formatCurrency(-r.value)}` : formatCurrency(Math.abs(r.value))}
                </span>
                <span className="hidden text-[13px] text-faint sm:block sm:text-[12px]">{r.hint}</span>
              </div>
            ))}
          </section>

          <section className="panel-card overflow-hidden">
            <header className="panel-card-header">
              <IconTrophy size={14} className="shrink-0 text-clay" />
              <div>
                <p className="text-[15px] leading-tight font-bold text-ink sm:text-[13px]">Produtos mais vendidos</p>
                <p className="text-[13px] text-faint sm:text-[12px]">Por receita gerada no período</p>
              </div>
            </header>
            <div className="divide-y divide-mist/70">
              {stats.topProducts.map((p, i) => {
                const maxRevenue = stats.topProducts[0].revenue;
                const pct = maxRevenue > 0 ? Math.round((p.revenue / maxRevenue) * 100) : 0;
                return (
                  <div key={i} className="px-5 py-4">
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="tabular-nums w-4 shrink-0 text-[13px] font-bold text-faint/70 sm:text-[12px]">
                          {i + 1}
                        </span>
                        <span className="truncate text-[15px] font-medium text-ink sm:text-[13px]">{p.name}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="tabular-nums text-[13px] text-faint sm:text-[12px]">
                          {plural(p.qty, 'unidade', 'unidades')}
                        </span>
                        <span className="tabular-nums text-[15px] font-semibold text-ink sm:text-[13px]">
                          {formatCurrency(p.revenue)}
                        </span>
                      </div>
                    </div>
                    <div
                      className="h-1.5 overflow-hidden rounded-full bg-mist/70"
                      role="img"
                      aria-label={`${pct}% da receita do produto mais vendido`}
                    >
                      <div
                        className="h-full w-[var(--w)] rounded-full bg-clay-l transition-[width] duration-500 ease-out"
                        style={{ '--w': `${pct}%` } as React.CSSProperties}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {stats.byCarrier.length > 0 && (
            <section className="panel-card overflow-hidden">
              <header className="panel-card-header">
                <IconTruck size={14} className="shrink-0 text-clay" />
                <div>
                  <p className="text-[15px] leading-tight font-bold text-ink sm:text-[13px]">Formas de entrega</p>
                  <p className="text-[13px] text-faint sm:text-[12px]">Quantos pedidos por transportadora</p>
                </div>
              </header>
              <div className="divide-y divide-mist/70">
                {stats.byCarrier.map((c, i) => (
                  <div key={i} className="flex items-center justify-between px-5 py-3.5">
                    <span className="text-[15px] text-ink sm:text-[13px]">{c.name}</span>
                    <span className="tabular-nums text-[15px] font-semibold text-mid sm:text-[13px]">
                      {c.count} pedido{c.count !== 1 ? 's' : ''}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
