'use client';
import { useEffect, useState } from 'react';
import { db } from '@/lib/firebase/db';
import { collection, query, orderBy, limit, where, onSnapshot, Timestamp } from 'firebase/firestore';
import type { Order } from '@/types';
import { diaBr, formatCurrency, formatQuando, inicioDoMesBr } from '@/lib/utils/format';
import Link from 'next/link';
import { InicioSkeleton } from '@/components/painel/PainelAreaSkeletons';
import { IconBox, IconMoney, IconCalendar, IconTrend, IconHourglass, IconProducts, IconArrowRight, IconTruck } from '@/components/ui/Icon';
import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { Rolling } from '@/components/ui/Rolling';
import { useAuth } from '@/lib/auth/AuthContext';
import { PainelPushOptIn } from '@/components/painel/PainelPushOptIn';
import { STATUS_PAGOS, vendasHojeEMes } from '@/lib/orders/relatorio';

const BADGE: Record<string, string> = {
  pending_payment: 'badge-pending', payment_expired: 'badge-pending', paid: 'badge-paid', preparing: 'badge-preparing',
  shipped: 'badge-shipped', delivered: 'badge-delivered', cancelled: 'badge-cancelled',
};
const LABEL: Record<string, string> = {
  pending_payment: 'Aguardando pagamento', payment_expired: 'PIX expirado', paid: 'Pago', preparing: 'Separando',
  shipped: 'A caminho', delivered: 'Entregue', cancelled: 'Cancelado',
};


export default function PainelDashboard() {
  const { user } = useAuth();
  const firstName = user?.displayName?.trim().split(/\s+/)[0] ?? '';
  // Duas consultas de propósito, com papéis diferentes:
  //
  // `recent` alimenta só a lista "Últimos pedidos" — 10 basta.
  // `monthly` alimenta os números e os avisos do topo.
  //
  // Antes existia só a primeira, e os KPIs eram calculados em cima
  // dela: "Pedidos no mês" e "Dinheiro no mês" só enxergavam os 10
  // pedidos mais recentes, então a partir do 11º pedido do mês os
  // números ficavam errados pra menos, sem nenhum aviso. O mesmo valia
  // pros avisos de "X pedidos precisam ser separados", que travavam em
  // 10. O mês é pelo dia do pagamento (payment.paidAt), como nos
  // Relatórios: antes era pelo createdAt e um PIX gerado no dia 31 e
  // pago no dia 1º contava no mês errado.
  const [recent, setRecent] = useState<Order[] | null>(null);
  const [monthly, setMonthly] = useState<Order[] | null>(null);
  // Pedidos que pedem ação, sem corte de data: um pedido pago no dia 31
  // sumia do aviso "para separar" no dia 1º.
  const [pending, setPending] = useState<Order[] | null>(null);
  // Pedidos pagos e cancelados (ou pagos depois do cancelamento) com o
  // dinheiro ainda por devolver.
  const [refunds, setRefunds] = useState<Order[] | null>(null);
  // Cancelados com o pacote na transportadora: o estoque espera a volta.
  const [awaitingReturn, setAwaitingReturn] = useState<Order[]>([]);
  const [loadError, setLoadError] = useState(false);
  // Dia de hoje em Brasília (AAAA-MM-DD). Vira sozinho à meia-noite: com o
  // painel aberto de um dia para o outro, "hoje" e "no mês" cortavam na
  // hora em que a página abriu.
  const [dia, setDia] = useState(() => diaBr(new Date()));
  const mesAtual = dia.slice(0, 7);

  useEffect(() => {
    const t = setInterval(() => setDia(diaBr(new Date())), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const unsubMonthly = onSnapshot(
      query(
        collection(db, 'orders'),
        where('status', 'in', [...STATUS_PAGOS]),
        where('payment.paidAt', '>=', Timestamp.fromDate(new Date(inicioDoMesBr(new Date(`${mesAtual}-01T12:00:00-03:00`))))),
        orderBy('payment.paidAt', 'desc'),
      ),
      snap => setMonthly(snap.docs.map(d => ({ id: d.id, ...d.data() } as Order))),
      err => { console.error('[painel] pedidos do mês:', err); setMonthly([]); setLoadError(true); }
    );
    return unsubMonthly;
  }, [mesAtual]);

  useEffect(() => {
    const unsubRecent = onSnapshot(
      query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(10)),
      snap => setRecent(snap.docs.map(d => ({ id: d.id, ...d.data() } as Order))),
      err => { console.error('[painel] pedidos recentes:', err); setRecent([]); setLoadError(true); }
    );
    const unsubPending = onSnapshot(
      query(collection(db, 'orders'), where('status', 'in', ['paid', 'preparing', 'pending_payment'])),
      snap => setPending(snap.docs.map(d => ({ id: d.id, ...d.data() } as Order))),
      err => { console.error('[painel] pedidos pendentes:', err); setPending([]); setLoadError(true); }
    );
    const unsubRefunds = onSnapshot(
      query(collection(db, 'orders'), where('payment.refundStatus', '==', 'pending')),
      snap => setRefunds(snap.docs.map(d => ({ id: d.id, ...d.data() } as Order))),
      err => { console.error('[painel] estornos pendentes:', err); setRefunds([]); }
    );
    const unsubAwaiting = onSnapshot(
      query(collection(db, 'orders'), where('restockPending', '==', true)),
      snap => setAwaitingReturn(snap.docs.map(d => ({ id: d.id, ...d.data() } as Order))),
      err => { console.error('[painel] pacotes para voltar:', err); setAwaitingReturn([]); }
    );
    return () => { unsubRecent(); unsubPending(); unsubRefunds(); unsubAwaiting(); };
  }, []);

  // Sem isso, uma falha de rede/permissão mostrava a tela zerada como se
  // não houvesse nenhuma venda.
  if (loadError) return <PanelErrorState message="Não foi possível carregar o resumo da loja." onRetry={() => window.location.reload()} />;
  if (recent === null || monthly === null || pending === null || refunds === null) return <InicioSkeleton />;

  // Mesma conta dos Relatórios (resumoVendas): sem pedido de teste, troca
  // soma só a diferença paga sem virar pedido, devolução total não é venda
  // e devolução parcial desconta da receita. "Hoje" é pelo dia do pagamento.
  // A consulta do mês novo pode chegar depois da virada: o filtro pelo dia
  // guardado tira o mês passado da conta enquanto isso.
  const { mes, hoje } = vendasHojeEMes(monthly, new Date(`${dia}T12:00:00-03:00`));

  const waiting = pending.filter(o => o.status === 'pending_payment').length;
  const needAction = pending.filter(o => o.status === 'paid').length;
  const readyToShip = pending.filter(o => o.status === 'preparing').length;

  const kpis = [
    { label: 'Pedidos hoje',    value: hoje.orders,  fmt: 'n' as const, desc: 'pedidos pagos',  Icon: IconBox },
    { label: 'Dinheiro hoje',   value: hoje.revenue, fmt: 'c' as const, desc: 'receita do dia', Icon: IconMoney },
    { label: 'Pedidos no mês',  value: mes.orders,   fmt: 'n' as const, desc: 'pedidos pagos',  Icon: IconCalendar },
    { label: 'Dinheiro no mês', value: mes.revenue,  fmt: 'c' as const, desc: 'receita do mês', Icon: IconTrend },
  ];

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-8">
        <h1 className="font-display text-2xl font-normal text-ink">{firstName ? `Olá, ${firstName}!` : 'Olá!'}</h1>
        <p className="mt-1 flex items-start gap-2 text-[13px] text-faint">
          <span className="panel-live-dot mt-1.5 shrink-0" aria-hidden="true" />
          Um resumo do que está acontecendo na loja, em tempo real.
        </p>
      </div>

      {/* Só aqui no Início: em todas as telas ele ocupava o topo do celular. */}
      <PainelPushOptIn />

      {(waiting > 0 || needAction > 0 || readyToShip > 0 || refunds.length > 0 || awaitingReturn.length > 0) && (
        <div className="mb-7 flex flex-col gap-2.5">
          {awaitingReturn.length > 0 && (
            <Link href={awaitingReturn.length === 1 ? `/painel/pedidos/${awaitingReturn[0].id}` : '/painel/pedidos?status=cancelled'} className="border group flex items-center justify-between gap-3 rounded-2xl border-amber-200/80 bg-amber-50 px-5 py-4 text-amber-800 transition-[background-color,box-shadow,transform] duration-200 hover:bg-amber-100 active:scale-[0.985] dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/15">
              <span className="flex min-w-0 items-center gap-3">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15">
                  <IconTruck size={17} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-bold">
                    {awaitingReturn.length} {awaitingReturn.length === 1 ? 'pacote cancelado voltando' : 'pacotes cancelados voltando'}
                  </span>
                  <span className="block text-[11px]">Quando chegar, devolva as peças ao estoque pelo pedido</span>
                </span>
              </span>
              <IconArrowRight size={16} className="shrink-0 opacity-50 transition-opacity group-hover:opacity-90" />
            </Link>
          )}
          {refunds.length > 0 && (
            <Link href={refunds.length === 1 ? `/painel/pedidos/${refunds[0].id}` : '/painel/pedidos?status=cancelled'} className="border group flex items-center justify-between gap-3 rounded-2xl border-red-200 bg-red-50 px-5 py-4 text-red-800 transition-[background-color,box-shadow,transform] duration-200 hover:bg-red-100 active:scale-[0.985] dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/15">
              <span className="flex min-w-0 items-center gap-3">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-500/15">
                  <IconMoney size={17} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-bold">
                    {refunds.length} {refunds.length === 1 ? 'estorno pendente' : 'estornos pendentes'}
                  </span>
                  <span className="block text-[11px] opacity-75">
                    {formatCurrency(refunds.reduce((s, o) => s + o.totalCents, 0))} a devolver para clientes de pedidos cancelados
                  </span>
                </span>
              </span>
              <IconArrowRight size={16} className="shrink-0 opacity-50 transition-opacity group-hover:opacity-90" />
            </Link>
          )}
          {needAction > 0 && (
            <Link href="/painel/pedidos?status=enviar" className="group flex items-center justify-between gap-3 rounded-2xl bg-clay px-5 py-4 text-paper shadow-card transition-[background-color,box-shadow,transform] duration-200 hover:bg-clay-d hover:shadow-card-hover active:scale-[0.985]">
              <span className="flex min-w-0 items-center gap-3">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-paper/15">
                  <IconBox size={17} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-bold">
                    {needAction} {needAction === 1 ? 'pedido para separar' : 'pedidos para separar'}
                  </span>
                  <span className="block text-[11px]">Já foram pagos e estão esperando</span>
                </span>
              </span>
              <IconArrowRight size={16} className="shrink-0 opacity-60 transition-opacity group-hover:opacity-100" />
            </Link>
          )}
          {readyToShip > 0 && (
            <Link href="/painel/pedidos?status=enviar" className="bg-paper border border-mist group flex items-center justify-between gap-3 rounded-2xl px-5 py-4 text-ink transition-[background-color,box-shadow,transform] duration-200 hover:bg-warm active:scale-[0.985]">
              <span className="flex min-w-0 items-center gap-3">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-warm">
                  <IconTruck size={17} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-bold">
                    {readyToShip} {readyToShip === 1 ? 'pedido separado' : 'pedidos separados'}, pronto{readyToShip === 1 ? '' : 's'} para despachar
                  </span>
                  <span className="block text-[11px] text-faint">Poste nos Correios ou chame o motoboy e informe no pedido</span>
                </span>
              </span>
              <IconArrowRight size={16} className="shrink-0 text-faint opacity-60 transition-opacity group-hover:opacity-100" />
            </Link>
          )}
          {waiting > 0 && (
            <Link href="/painel/pedidos?status=pending_payment" className="border group flex items-center justify-between gap-3 rounded-2xl border-amber-200/80 bg-amber-50 px-5 py-4 text-amber-800 transition-[background-color,box-shadow,transform] duration-200 hover:bg-amber-100 active:scale-[0.985] dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/15">
              <span className="flex min-w-0 items-center gap-3">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15">
                  <IconHourglass size={17} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-bold">
                    {waiting} {waiting === 1 ? 'pedido aguardando pagamento' : 'pedidos aguardando pagamento'}
                  </span>
                  <span className="block text-[11px]">Normal levar alguns minutos até o PIX cair</span>
                </span>
              </span>
              <IconArrowRight size={16} className="shrink-0 opacity-50 transition-opacity group-hover:opacity-90" />
            </Link>
          )}
        </div>
      )}

      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map(k => (
          <div key={k.label} className="panel-stat">
            <span className="panel-stat-icon mb-3"><k.Icon size={17} /></span>
            <p className="mb-1 text-[11px] font-semibold tracking-[0.12em] text-faint uppercase">{k.label}</p>
            {/* Venda nova com o painel aberto: o número sobe rolando no lugar,
                sem empurrar nada (antes trocava seco e a largura dançava). */}
            <p className="font-display tabular-nums text-2xl leading-none text-ink">
              <Rolling value={k.value}>{k.fmt === 'c' ? formatCurrency(k.value) : k.value}</Rolling>
            </p>
            <p className="mt-1 text-[12px] text-faint">{k.desc}</p>
          </div>
        ))}
      </div>

      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-display text-lg font-normal text-ink">Últimos pedidos</h2>
        <Link href="/painel/pedidos" className="-mr-2 inline-flex min-h-10 items-center gap-1 px-2 text-[12px] font-semibold text-clay transition-colors hover:text-clay-d">
          Ver todos
          <IconArrowRight size={13} />
        </Link>
      </div>

      <div className="panel-card divide-y divide-mist/70 overflow-hidden">
        {recent.length === 0 ? (
          <div className="panel-empty">
            <span className="panel-empty-icon"><IconProducts size={20} /></span>
            <p className="text-[13px] font-medium text-ink">Nenhum pedido ainda</p>
            <p className="mt-1 text-[12px] text-faint">Quando alguém comprar, o pedido aparece aqui na hora.</p>
          </div>
        ) : recent.map(o => (
          <Link
            key={o.id}
            href={`/painel/pedidos/${o.id}`}
            className="panel-row group flex items-center justify-between gap-3 active:bg-warm"
          >
            {/* No celular o nome fica em cima do status: lado a lado, "Aguardando
                pagamento" quebrava em duas linhas dentro do selo. */}
            <span className="flex min-w-0 flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-3">
              <span className="max-w-full min-w-0 truncate text-[14px] font-medium text-ink">
                {(o as Order & { customerName?: string }).customerName || `#${o.id.slice(-8).toUpperCase()}`}
              </span>
              <span className={`${BADGE[o.status] ?? 'badge'} whitespace-nowrap`}>{LABEL[o.status] ?? o.status}</span>
            </span>
            {/* No celular o valor fica em cima da data: lado a lado, o selo
                "Aguardando pagamento" passava por cima da data. */}
            <span className="flex shrink-0 items-center gap-3 sm:gap-4">
              <span className="flex flex-col items-end gap-0.5 sm:flex-row-reverse sm:items-center sm:gap-4">
                <span className="font-display text-sm text-ink">{formatCurrency(o.totalCents)}</span>
                <span className="text-[11px] whitespace-nowrap text-faint">{formatQuando(o.createdAt)}</span>
              </span>
              <IconArrowRight size={13} className="text-faint transition-transform duration-150 group-hover:translate-x-0.5" />
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
