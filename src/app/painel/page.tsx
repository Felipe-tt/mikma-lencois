'use client';
import { collection, query, orderBy, limit, where, onSnapshot, Timestamp } from 'firebase/firestore';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { InicioSkeleton } from '@/components/painel/PainelAreaSkeletons';
import { PainelPushOptIn } from '@/components/painel/PainelPushOptIn';
import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { IconBox, IconMoney, IconHourglass, IconProducts, IconArrowRight, IconTruck } from '@/components/ui/Icon';
import { Rolling } from '@/components/ui/Rolling';
import { useAuth } from '@/lib/auth/AuthContext';
import { db } from '@/lib/firebase/db';
import { STATUS_PAGOS, vendasHojeEMes } from '@/lib/orders/relatorio';
import { diaBr, formatCurrency, formatQuando, inicioDoMesBr } from '@/lib/utils/format';
import type { Order } from '@/types';

const BADGE: Record<string, string> = {
  pending_payment: 'badge-pending',
  payment_expired: 'badge-pending',
  paid: 'badge-paid',
  preparing: 'badge-preparing',
  shipped: 'badge-shipped',
  delivered: 'badge-delivered',
  cancelled: 'badge-cancelled',
};
// Diz o que falta, não só o estado: "Pago" sozinho não dizia que o
// pedido ainda esperava ser separado.
const LABEL: Record<string, string> = {
  pending_payment: 'Aguardando pagamento',
  payment_expired: 'PIX expirado',
  paid: 'Pago, falta separar',
  preparing: 'Pronto para enviar',
  shipped: 'A caminho',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
};

type Tom = 'primary' | 'neutral' | 'danger' | 'warning' | 'quiet';
interface Tarefa {
  key: string;
  tone: Tom;
  href: string;
  Icon: typeof IconBox;
  title: string;
  text: string;
}

const TONE: Record<Tom, { card: string; icon: string; text: string }> = {
  primary: {
    card: 'bg-clay text-paper shadow-card hover:bg-clay-d hover:shadow-card-hover',
    icon: 'bg-paper/15',
    text: 'text-paper/90',
  },
  neutral: { card: 'bg-paper border border-mist text-ink hover:bg-warm', icon: 'bg-warm', text: 'text-mid' },
  danger: {
    card: 'border border-red-200 bg-red-50 text-red-800 hover:bg-red-100 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/15',
    icon: 'bg-red-500/15',
    text: '',
  },
  warning: {
    card: 'border border-amber-200/80 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/15',
    icon: 'bg-amber-500/15',
    text: '',
  },
  // Não pede nada da pessoa: sem cor de alerta.
  quiet: {
    card: 'bg-paper/60 border border-mist/70 text-ink hover:bg-warm',
    icon: 'bg-warm text-mid',
    text: 'text-mid',
  },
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
        where(
          'payment.paidAt',
          '>=',
          Timestamp.fromDate(new Date(inicioDoMesBr(new Date(`${mesAtual}-01T12:00:00-03:00`)))),
        ),
        orderBy('payment.paidAt', 'desc'),
      ),
      snap => setMonthly(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Order)),
      err => {
        console.error('[painel] pedidos do mês:', err);
        setMonthly([]);
        setLoadError(true);
      },
    );
    return unsubMonthly;
  }, [mesAtual]);

  useEffect(() => {
    const unsubRecent = onSnapshot(
      query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(10)),
      snap => setRecent(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Order)),
      err => {
        console.error('[painel] pedidos recentes:', err);
        setRecent([]);
        setLoadError(true);
      },
    );
    const unsubPending = onSnapshot(
      query(collection(db, 'orders'), where('status', 'in', ['paid', 'preparing', 'pending_payment'])),
      snap => setPending(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Order)),
      err => {
        console.error('[painel] pedidos pendentes:', err);
        setPending([]);
        setLoadError(true);
      },
    );
    const unsubRefunds = onSnapshot(
      query(collection(db, 'orders'), where('payment.refundStatus', '==', 'pending')),
      snap => setRefunds(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Order)),
      err => {
        console.error('[painel] estornos pendentes:', err);
        setRefunds([]);
      },
    );
    const unsubAwaiting = onSnapshot(
      query(collection(db, 'orders'), where('restockPending', '==', true)),
      snap => setAwaitingReturn(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Order)),
      err => {
        console.error('[painel] pacotes para voltar:', err);
        setAwaitingReturn([]);
      },
    );
    return () => {
      unsubRecent();
      unsubPending();
      unsubRefunds();
      unsubAwaiting();
    };
  }, []);

  // Sem isso, uma falha de rede/permissão mostrava a tela zerada como se
  // não houvesse nenhuma venda.
  if (loadError) {
    return (
      <PanelErrorState message="Não foi possível carregar o resumo da loja." onRetry={() => window.location.reload()} />
    );
  }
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

  const refundTotal = refunds.reduce((s, o) => s + o.totalCents, 0);
  // Ordem pelo que a pessoa precisa fazer primeiro: separar e despachar são
  // o dia a dia; aguardando pagamento vem por último porque não pede nada.
  const tarefas: Tarefa[] = [];
  if (needAction > 0) {
    tarefas.push({
      key: 'separar',
      tone: 'primary',
      href: '/painel/pedidos?status=enviar',
      Icon: IconBox,
      title: `${needAction} ${needAction === 1 ? 'pedido para separar' : 'pedidos para separar'}`,
      text: needAction === 1 ? 'Já foi pago. Separe as peças e embale.' : 'Já foram pagos. Separe as peças e embale.',
    });
  }
  if (readyToShip > 0) {
    tarefas.push({
      key: 'despachar',
      tone: 'neutral',
      href: '/painel/pedidos?status=enviar',
      Icon: IconTruck,
      title: `${readyToShip} ${readyToShip === 1 ? 'pacote pronto para enviar' : 'pacotes prontos para enviar'}`,
      text: 'Poste nos Correios ou chame o motoboy e marque no pedido.',
    });
  }
  if (refunds.length > 0) {
    tarefas.push({
      key: 'estorno',
      tone: 'danger',
      href: refunds.length === 1 ? `/painel/pedidos/${refunds[0].id}` : '/painel/pedidos?status=cancelled',
      Icon: IconMoney,
      title: `Devolver ${formatCurrency(refundTotal)} ${refunds.length === 1 ? 'a 1 cliente' : `a ${refunds.length} clientes`}`,
      text:
        refunds.length === 1
          ? 'O pedido foi cancelado depois de pago.'
          : 'Os pedidos foram cancelados depois de pagos.',
    });
  }
  if (awaitingReturn.length > 0) {
    tarefas.push({
      key: 'voltando',
      tone: 'warning',
      href:
        awaitingReturn.length === 1 ? `/painel/pedidos/${awaitingReturn[0].id}` : '/painel/pedidos?status=cancelled',
      Icon: IconTruck,
      title: `${awaitingReturn.length} ${awaitingReturn.length === 1 ? 'pacote cancelado está voltando' : 'pacotes cancelados estão voltando'}`,
      text: 'Quando chegar, abra o pedido e devolva as peças ao estoque.',
    });
  }
  if (waiting > 0) {
    tarefas.push({
      key: 'aguardando',
      tone: 'quiet',
      href: '/painel/pedidos?status=pending_payment',
      Icon: IconHourglass,
      title: `${waiting} ${waiting === 1 ? 'pedido esperando o pagamento' : 'pedidos esperando o pagamento'}`,
      text: 'O cliente ainda não pagou. Não precisa fazer nada.',
    });
  }
  const pedemAcao = tarefas.filter(t => t.tone !== 'quiet').length;

  // Dois números por período, em frase: os 4 cartões de antes repetiam
  // "pedidos pagos" e "receita do dia" e cada valor ficava longe do seu nome.
  const vendas = [
    { label: 'Hoje', value: hoje.revenue, orders: hoje.orders },
    { label: 'Neste mês', value: mes.revenue, orders: mes.orders },
  ];

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <h1 className="font-display text-2xl font-normal text-ink">{firstName ? `Olá, ${firstName}!` : 'Olá!'}</h1>
        {/* Responde a primeira pergunta de quem abre: tem algo para eu fazer?
            Antes era uma frase genérica com um ponto piscando sem parar. */}
        <p className="mt-1 text-[15px] text-mid">
          {pedemAcao === 0
            ? 'Tudo em dia. Nenhum pedido esperando por você agora.'
            : pedemAcao === 1
              ? 'Tem 1 coisa esperando por você.'
              : `Tem ${pedemAcao} coisas esperando por você.`}
        </p>
      </div>

      {/* Só aqui no Início: em todas as telas ele ocupava o topo do celular. */}
      <PainelPushOptIn />

      {tarefas.length > 0 && (
        <section aria-labelledby="inicio-fazer" className="mb-8">
          <h2 id="inicio-fazer" className="font-display mb-3 text-lg font-normal text-ink">
            O que fazer agora
          </h2>
          <ul className="flex flex-col gap-2.5">
            {tarefas.map(t => (
              <li key={t.key}>
                <Link
                  href={t.href}
                  className={`group flex items-center gap-3.5 rounded-2xl px-4 py-4 transition-[background-color,box-shadow,transform] duration-200 active:scale-[0.985] sm:px-5 ${TONE[t.tone].card}`}
                >
                  <span
                    className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${TONE[t.tone].icon}`}
                  >
                    <t.Icon size={19} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] leading-snug font-bold">{t.title}</span>
                    <span className={`mt-0.5 block text-[15px] leading-snug sm:text-[14px] ${TONE[t.tone].text}`}>
                      {t.text}
                    </span>
                  </span>
                  <IconArrowRight
                    size={18}
                    className="shrink-0 opacity-60 transition-[opacity,translate] duration-150 group-hover:translate-x-0.5 group-hover:opacity-100"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="inicio-vendas" className="mb-8">
        <h2 id="inicio-vendas" className="font-display mb-3 text-lg font-normal text-ink">
          Vendas
        </h2>
        <div className="panel-card grid divide-y divide-mist/70 overflow-hidden sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          {vendas.map(v => (
            <div key={v.label} className="flex items-center justify-between gap-3 px-5 py-4">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-ink">{v.label}</p>
                <p className="text-[15px] text-mid sm:text-[14px]">
                  <Rolling value={v.orders}>{v.orders}</Rolling> {v.orders === 1 ? 'pedido pago' : 'pedidos pagos'}
                </p>
              </div>
              {/* Venda nova com o painel aberto: o número sobe rolando no lugar,
                  sem empurrar nada (antes trocava seco e a largura dançava). */}
              <p className="font-display tabular-nums shrink-0 text-2xl leading-none text-ink">
                <Rolling value={v.value}>{formatCurrency(v.value)}</Rolling>
              </p>
            </div>
          ))}
        </div>
      </section>

      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-normal text-ink">Últimos pedidos</h2>
        <Link
          href="/painel/pedidos"
          className="-mr-2 inline-flex min-h-12 items-center gap-1.5 px-2 text-[15px] font-semibold text-clay transition-colors hover:text-clay-d sm:text-[14px]"
        >
          Ver todos
          <IconArrowRight size={15} />
        </Link>
      </div>

      <div className="panel-card divide-y divide-mist/70 overflow-hidden">
        {recent.length === 0 ? (
          <div className="panel-empty">
            <span className="panel-empty-icon">
              <IconProducts size={20} />
            </span>
            <p className="text-[15px] font-medium text-ink">Nenhum pedido ainda</p>
            <p className="mt-1 text-[15px] text-mid sm:text-[14px]">
              Quando alguém comprar, o pedido aparece aqui na hora.
            </p>
          </div>
        ) : (
          recent.map(o => (
            <Link
              key={o.id}
              href={`/painel/pedidos/${o.id}`}
              className="panel-row group flex items-center justify-between gap-3 active:bg-warm"
            >
              {/* No celular o nome fica em cima do status: lado a lado, "Aguardando
                pagamento" quebrava em duas linhas dentro do selo. */}
              <span className="flex min-w-0 flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-3">
                <span className="max-w-full min-w-0 truncate text-[15px] font-medium text-ink">
                  {(o as Order & { customerName?: string }).customerName || `#${o.id.slice(-8).toUpperCase()}`}
                </span>
                <span className={`${BADGE[o.status] ?? 'badge'} whitespace-nowrap`}>{LABEL[o.status] ?? o.status}</span>
              </span>
              {/* No celular o valor fica em cima da data: lado a lado, o selo
                "Aguardando pagamento" passava por cima da data. */}
              <span className="flex shrink-0 items-center gap-3 sm:gap-4">
                <span className="flex flex-col items-end gap-0.5 sm:flex-row-reverse sm:items-center sm:gap-4">
                  <span className="font-display text-[15px] text-ink">{formatCurrency(o.totalCents)}</span>
                  <span className="text-[15px] whitespace-nowrap text-mid sm:text-[13px]">
                    {formatQuando(o.createdAt)}
                  </span>
                </span>
                <IconArrowRight
                  size={13}
                  className="text-faint transition-transform duration-150 group-hover:translate-x-0.5"
                />
              </span>
            </Link>
          ))
        )}
      </div>
    </div>
  );
}
