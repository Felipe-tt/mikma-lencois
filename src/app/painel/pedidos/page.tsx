'use client';
import { collection, query, orderBy, onSnapshot, where, limit } from 'firebase/firestore';
import Link from 'next/link';
import React, { useEffect, useLayoutEffect, useState, useMemo, useRef } from 'react';

import { DicaAtalho, useBuscaAtalho } from '@/components/painel/BuscaAtalho';
import { CorreiosBatchBar } from '@/components/painel/CorreiosBatchBar';
import { PedidosSkeleton } from '@/components/painel/PainelAreaSkeletons';
import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconAlert, IconBox, IconTruck, IconCheck, IconHourglass, IconX, IconSearch } from '@/components/ui/Icon';
import { Toast } from '@/components/ui/Toast';
import { db } from '@/lib/firebase/db';
import { useClientValue } from '@/lib/hooks/useClientOnly';
import { callApi } from '@/lib/platform/callApi';
import { diaBr, formatCurrency, formatQuando } from '@/lib/utils/format';
import type { Order } from '@/types';

const STATUS_LABEL: Record<string, string> = {
  pending_payment: 'Esperando pagamento',
  payment_expired: 'PIX venceu sem pagar',
  paid: 'Pago, falta separar',
  preparing: 'Separando',
  shipped: 'A caminho',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
};

const BADGE: Record<string, string> = {
  pending_payment: 'badge-pending',
  payment_expired: 'badge-pending',
  paid: 'badge-paid',
  preparing: 'badge-preparing',
  shipped: 'badge-shipped',
  delivered: 'badge-delivered',
  cancelled: 'badge-cancelled bg-warm',
};

const FILTERS: Array<{
  id: string;
  label: string;
  Icon?: React.FC<React.SVGProps<SVGSVGElement> & { size?: number }>;
}> = [
  { id: 'todos', label: 'Todos' },
  { id: 'enviar', label: 'Para enviar', Icon: IconBox },
  { id: 'shipped', label: 'A caminho', Icon: IconTruck },
  { id: 'delivered', label: 'Entregues', Icon: IconCheck },
  { id: 'pending_payment', label: 'Esperando pagar', Icon: IconHourglass },
  { id: 'payment_expired', label: 'PIX vencido', Icon: IconHourglass },
  { id: 'cancelled', label: 'Cancelados', Icon: IconX },
];

// "Para enviar" junta os pagos e os que estão sendo separados: o pedido
// não muda de aba no meio do caminho, separa e despacha no mesmo lugar.
const PARA_ENVIAR = ['paid', 'preparing'];

function readStatusFilter() {
  const s = new URLSearchParams(window.location.search).get('status');
  if (s && PARA_ENVIAR.includes(s)) return 'enviar';
  return s && FILTERS.some(f => f.id === s) ? s : 'todos';
}

function paymentLabel(order: Order) {
  const method = order.payment?.method;
  if (method === 'card') {
    const n = order.payment?.installments ?? 1;
    return n > 1 ? `Cartão ${n}x` : 'Cartão à vista';
  }
  return 'PIX';
}

function carrierLabel(carrier?: string | null) {
  if (!carrier) return '';
  if (carrier === 'pickup') return 'Retirada';
  if (carrier.startsWith('correios_pac')) return 'Correios PAC';
  if (carrier.startsWith('correios_sedex')) return 'Correios SEDEX';
  if (carrier.startsWith('jadlog')) return 'Jadlog';
  if (carrier === 'uber_direct') return 'Uber Direct';
  if (carrier === 'manual') return 'Entrega própria';
  return carrier.replace(/_/g, ' ');
}

const PAGE = 50;
const ACTIVE_STATUSES = ['paid', 'preparing', 'pending_payment'];

export default function PainelPedidos() {
  // Antes um listener em tempo real sobre TODOS os pedidos da loja: no 4G
  // o painel ia ficando mais lento (e caro) a cada venda. Agora:
  // - pedidos que pedem ação (pagos, separando, aguardando) sempre todos;
  // - o histórico vem de 50 em 50, com o filtro aplicado no servidor.
  const [active, setActive] = useState<Order[]>([]);
  const [page, setPage] = useState<Order[]>([]);
  const [pageSize, setPageSize] = useState(PAGE);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [customers, setCustomers] = useState<Record<string, { name?: string; email?: string }>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // Filtro na URL (?status=paid): os avisos do início abrem a lista já
  // filtrada, e voltar do pedido mantém o filtro em que a pessoa estava.
  // Lido do location depois de montar (useSearchParams exigiria Suspense).
  const urlFilter = useClientValue(readStatusFilter, 'todos');
  const [chosenFilter, setFilterState] = useState<string | null>(null);
  const filter = chosenFilter ?? urlFilter;
  function setFilter(id: string) {
    setFilterState(id);
    setPageSize(PAGE);
    const url = new URL(window.location.href);
    if (id === 'todos') url.searchParams.delete('status');
    else url.searchParams.set('status', id);
    window.history.replaceState(window.history.state, '', url);
  }
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  useBuscaAtalho(searchRef);
  // Filtro da última resposta do servidor. Trocou de aba e a lista nova
  // ainda não chegou: a antiga fica apagada (e não parece já ser a nova).
  const [shownFilter, setShownFilter] = useState<string | null>(null);
  const stale = shownFilter !== null && shownFilter !== filter;
  const [dispatching, setDispatching] = useState<string | null>(null);
  const [updating, setUpdating] = useState<string | null>(null);
  // Aviso depois de despachar daqui: o pedido sai da aba e a pessoa vê
  // para onde ele foi (antes só sumia da lista).
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    return onSnapshot(
      query(collection(db, 'orders'), where('status', 'in', ACTIVE_STATUSES)),
      snap => {
        setActive(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Order));
        setLoadError(false);
      },
      err => {
        console.error('[painel/pedidos] onSnapshot ativos:', err);
        setLoadError(true);
        setLoading(false);
      },
    );
  }, []);

  useEffect(() => {
    const base = collection(db, 'orders');
    const q =
      filter === 'todos'
        ? query(base, orderBy('createdAt', 'desc'), limit(pageSize))
        : filter === 'enviar'
          ? query(base, where('status', 'in', PARA_ENVIAR), orderBy('createdAt', 'desc'), limit(pageSize))
          : query(base, where('status', '==', filter), orderBy('createdAt', 'desc'), limit(pageSize));
    return onSnapshot(
      q,
      snap => {
        setPage(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Order));
        setShownFilter(filter);
        setHasMore(snap.size >= pageSize);
        setLoadError(false);
        setLoading(false);
        setLoadingMore(false);
      },
      err => {
        console.error('[painel/pedidos] onSnapshot:', err);
        setLoadError(true);
        setLoading(false);
        setLoadingMore(false);
      },
    );
  }, [filter, pageSize]);

  // Junta os dois conjuntos (sem repetir) na ordem do mais novo pro mais antigo.
  const orders = useMemo(() => {
    const byId = new Map<string, Order>();
    for (const o of page) byId.set(o.id, o);
    if (filter === 'todos' || filter === 'enviar' || ACTIVE_STATUSES.includes(filter)) {
      for (const o of active) {
        if (filter === 'todos' || o.status === filter || (filter === 'enviar' && PARA_ENVIAR.includes(o.status))) {
          byId.set(o.id, o);
        }
      }
    }
    const ts = (o: Order) => {
      const d = o.createdAt as unknown;
      if (d && typeof d === 'object' && 'seconds' in (d as object)) return (d as { seconds: number }).seconds * 1000;
      return Date.parse(String(d ?? '')) || 0;
    };
    const lista = Array.from(byId.values());
    // Para enviar: o que já está sendo separado primeiro, depois os pagos;
    // dentro de cada um, o mais antigo primeiro (quem pagou antes sai antes).
    if (filter === 'enviar') {
      const ordem = (o: Order) => (o.status === 'preparing' ? 0 : 1);
      return lista.sort((a, b) => ordem(a) - ordem(b) || ts(a) - ts(b));
    }
    return lista.sort((a, b) => ts(b) - ts(a));
  }, [page, active, filter]);

  // Busca os dados de cliente (nome/e-mail) dos pedidos atuais, Order só
  // guarda userId, então carrega em lote a cada mudança no conjunto de
  // usuários referenciados, em vez de 1 leitura por pedido a cada render.
  useEffect(() => {
    // Pedidos novos já trazem customerName/customerEmail; só busca o
    // cadastro dos antigos.
    const ids = Array.from(
      new Set(
        orders
          .filter(o => !(o as Order & { customerName?: string }).customerName)
          .map(o => o.userId)
          .filter(Boolean),
      ),
    );
    const missing = ids.filter(id => !(id in customers));
    if (missing.length === 0) return;

    (async () => {
      const { doc: docRef, getDoc } = await import('firebase/firestore');
      const entries = await Promise.all(
        missing.map(async id => {
          try {
            const snap = await getDoc(docRef(db, 'users', id));
            const d = snap.data();
            return [id, { name: d?.name as string | undefined, email: d?.email as string | undefined }] as const;
          } catch {
            return [id, {}] as const;
          }
        }),
      );
      setCustomers(prev => ({ ...prev, ...Object.fromEntries(entries) }));
    })();
  }, [orders, customers]);

  // Antes chamava com PATCH (a rota só aceita POST) e não olhava a
  // resposta: o botão mostrava "Atualizando…" e nada acontecia.
  async function markPreparing(orderId: string) {
    setUpdating(orderId);
    try {
      const { res, data: err } = await callApi(`/api/orders/${orderId}/update-status`, {
        method: 'POST',
        body: { fromStatus: 'paid' },
      });
      if (!res.ok) {
        await confirmDialog({
          message: err.error ?? 'Não deu pra atualizar o pedido. Tente de novo.',
          alertOnly: true,
        });
      }
    } catch {
      await confirmDialog({ message: 'Sem conexão. Tente de novo.', alertOnly: true });
    } finally {
      setUpdating(null);
    }
  }

  // Só Uber Direct e retirada despacham por aqui; Correios/Jadlog precisam
  // do código de rastreio, que é informado no detalhe do pedido.
  async function dispatch(orderId: string, forceOverspend = false) {
    setDispatching(orderId);
    try {
      const { res, data: err } = await callApi<{ message: string; status?: string }>('/api/delivery', {
        method: 'POST',
        body: { orderId, ...(forceOverspend ? { forceOverspend: true } : {}) },
      });
      if (!res.ok) {
        // Mesmo tratamento do detalhe do pedido: a Uber recotou acima da
        // margem e o servidor pede confirmação. Antes aparecia o código cru
        // "overspend_confirmation_required" e não dava pra confirmar.
        if (err.error === 'overspend_confirmation_required') {
          const { confirmed } = await confirmDialog({
            message: 'Custo da Uber Direct acima do cotado no checkout',
            detail: err.message,
            confirmLabel: 'Despachar mesmo assim',
            variant: 'danger',
          });
          if (confirmed) {
            setDispatching(null);
            return dispatch(orderId, true);
          }
          return;
        }
        await confirmDialog({
          message: err.error ?? 'Não deu pra despachar. Abra o pedido pra ver os detalhes.',
          alertOnly: true,
        });
      } else {
        setAviso(
          `Pedido #${orderId.slice(-8).toUpperCase()} foi para "${STATUS_LABEL[err.status ?? 'shipped'] ?? 'A caminho'}".`,
        );
      }
    } catch {
      await confirmDialog({ message: 'Sem conexão. Tente de novo.', alertOnly: true });
    } finally {
      setDispatching(null);
    }
  }

  async function handleDeleteCancelled() {
    const cancelled = orders.filter(o => o.status === 'cancelled');
    if (!cancelled.length) return;
    const count = cancelled.length;
    const { confirmed } = await confirmDialog({
      message: `Apagar ${count} pedido${count !== 1 ? 's' : ''} cancelado${count !== 1 ? 's' : ''}?`,
      detail:
        'Só são apagados os cancelados há mais de 30 dias que nunca foram pagos. Pedidos estornados ficam no histórico. Esta ação não tem como desfazer.',
      confirmLabel: 'Apagar pedidos',
      variant: 'danger',
    });
    if (!confirmed) return;
    try {
      const { res, data } = await callApi<{ deleted: number }>('/api/orders/delete-cancelled', { method: 'DELETE' });
      if (!res.ok) throw new Error(data.error);
      const kept = count - (data.deleted ?? 0);
      await confirmDialog({
        message: `${data.deleted ?? 0} pedido${data.deleted === 1 ? '' : 's'} apagado${data.deleted === 1 ? '' : 's'}.`,
        detail:
          kept > 0
            ? `${kept} ${kept === 1 ? 'ficou' : 'ficaram'}: pedidos que chegaram a ser pagos (estornos) ou cancelados há menos de 30 dias ficam guardados pro histórico.`
            : undefined,
        alertOnly: true,
      });
    } catch (err) {
      await confirmDialog({
        message: err instanceof Error && err.message ? err.message : 'Erro ao apagar. Tente novamente.',
        alertOnly: true,
      });
    }
  }

  const filtered = useMemo(() => {
    let list = orders;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      // O número aparece na lista como "#AB12CD34": quem copia com o "#"
      // também acha o pedido (antes a busca não achava nada).
      const num = q.replace(/^#\s*/, '');
      list = list.filter(o => {
        const own = o as Order & { customerName?: string; customerEmail?: string };
        const c = own.customerName ? { name: own.customerName, email: own.customerEmail } : customers[o.userId];
        return (
          (num !== '' && o.id.toLowerCase().includes(num)) ||
          (c?.name ?? '').toLowerCase().includes(q) ||
          (c?.email ?? '').toLowerCase().includes(q) ||
          (o.address?.city ?? '').toLowerCase().includes(q)
        );
      });
    }
    return list;
  }, [orders, customers, search]);

  // Pedido que muda de status e sai da aba (despachado aqui ou em outro
  // aparelho) não some de estalo: fica no lugar enquanto esmaece e encolhe
  // um pouco, e só então sai. Troca de aba, busca ou lista nova chegando do
  // servidor não animam nada.
  const [saindo, setSaindo] = useState<Array<{ order: Order; index: number }>>([]);
  const anterior = useRef<{ chave: string; lista: Order[] }>({ chave: '', lista: [] });
  useLayoutEffect(() => {
    const chave = `${shownFilter}|${filter}|${search}`;
    const prev = anterior.current;
    anterior.current = { chave, lista: filtered };
    if (prev.chave !== chave) return;
    const ids = new Set(filtered.map(o => o.id));
    const sumiram = prev.lista.flatMap((order, index) => (ids.has(order.id) ? [] : [{ order, index }]));
    if (sumiram.length === 0 || sumiram.length > 5) return;
    setSaindo(s => [...s.filter(g => !sumiram.some(n => n.order.id === g.order.id)), ...sumiram]);
  }, [filtered, shownFilter, filter, search]);
  const linhas = useMemo(() => {
    const ids = new Set(filtered.map(o => o.id));
    const out = filtered.map(order => ({ order, sai: false }));
    for (const g of [...saindo].sort((a, b) => a.index - b.index)) {
      if (!ids.has(g.order.id)) out.splice(Math.min(g.index, out.length), 0, { order: g.order, sai: true });
    }
    return out;
  }, [filtered, saindo]);
  function animarSaida(el: HTMLDivElement | null, id: string) {
    if (!el || el.dataset.saindo) return;
    el.dataset.saindo = '1';
    const fim = () => setSaindo(s => s.filter(g => g.order.id !== id));
    if (typeof el.animate !== 'function') {
      fim();
      return;
    }
    const menos = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.animate(
      menos
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [
            { opacity: 1, transform: 'none' },
            { opacity: 0, transform: 'scale(0.97)' },
          ],
      { duration: menos ? 120 : 180, easing: 'ease-in', fill: 'forwards' },
    ).finished.then(fim, fim);
  }

  const needActionCount = active.filter(o => o.status === 'paid').length;
  const cancelledCount = orders.filter(o => o.status === 'cancelled').length;
  // Mesmo critério do início: pagos hoje (antes contava também cancelados
  // e PIX não pagos criados hoje, e os dois números não batiam).
  const todayCount = [...active, ...page].filter((o, i, all) => {
    if (all.findIndex(x => x.id === o.id) !== i) return false;
    const d = o.payment?.paidAt as unknown;
    if (!d || o.status === 'cancelled') return false;
    const date =
      typeof d === 'object' && 'seconds' in (d as object)
        ? new Date((d as { seconds: number }).seconds * 1000)
        : new Date(d as string);
    return !Number.isNaN(date.getTime()) && diaBr(date) === diaBr(new Date());
  }).length;

  if (loading) return <PedidosSkeleton />;
  if (loadError) return <PanelErrorState message="Não foi possível carregar os pedidos." />;

  return (
    <div className="mx-auto max-w-6xl">
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display sr-only text-2xl font-normal text-ink lg:not-sr-only">Pedidos</h1>
          <p className="mt-1 text-[15px] text-faint sm:text-[13px]">
            {todayCount} pedido{todayCount === 1 ? '' : 's'} pago{todayCount === 1 ? '' : 's'} hoje
          </p>
        </div>
      </div>

      {/* Alerta de ação necessária */}
      {needActionCount > 0 && filter !== 'enviar' && (
        <div className="border mb-5 flex items-center gap-3 rounded-xl border-clay-l/30 bg-clay-l/10 px-4 py-3.5">
          <IconAlert size={18} className="shrink-0 text-clay" />
          <p className="flex-1 text-[15px] text-ink">
            <strong>
              {needActionCount} pedido{needActionCount > 1 ? 's' : ''} pago{needActionCount > 1 ? 's' : ''}
            </strong>{' '}
            esperando você separar.
          </p>
          <button
            onClick={() => setFilter('enviar')}
            className="min-h-11 shrink-0 rounded-full bg-clay px-4 text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-clay-d active:scale-[0.96] sm:text-[14px]"
          >
            Ver quais
          </button>
        </div>
      )}

      <CorreiosBatchBar orders={active} />

      {/* Filtros + Busca */}
      <div className="mb-5 flex flex-col gap-3">
        <div className="scrollbar-none flex gap-2 overflow-x-auto pb-1">
          {FILTERS.map(f => {
            // Contagem exata só dos que pedem ação (carregados inteiros);
            // o histórico é paginado, então ali não mostra número.
            const count =
              f.id === 'enviar'
                ? active.filter(o => PARA_ENVIAR.includes(o.status)).length
                : ACTIVE_STATUSES.includes(f.id)
                  ? active.filter(o => o.status === f.id).length
                  : null;
            if (count === 0 && filter !== f.id) return null;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                aria-pressed={filter === f.id}
                className={`border flex min-h-11 shrink-0 items-center gap-1.5 px-3.5 py-2 text-[15px] font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.96] sm:text-[14px] ${filter === f.id ? 'border-ink bg-ink text-paper' : 'bg-paper border-mist text-mid hover:bg-warm'} rounded-full`}
              >
                {f.Icon && <f.Icon size={14} className="shrink-0" />}
                {f.label}
                {count !== null && <span className="tabular-nums text-[15px] font-bold sm:text-[13px]">{count}</span>}
              </button>
            );
          })}
        </div>

        {/* Busca */}
        <div className="relative">
          <svg
            aria-hidden="true"
            className="absolute top-1/2 left-3 -translate-y-1/2 text-faint"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
          {/* type=search: o teclado do celular troca o Enter por "Buscar"; o X
              nativo some (o do navegador é minúsculo) e entra um de 44px. */}
          <input
            ref={searchRef}
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape' && search) {
                e.preventDefault();
                setSearch('');
              }
            }}
            placeholder="Nome do cliente ou nº do pedido"
            aria-label="Buscar pedidos"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className="border border-mist bg-white peer w-full rounded-xl py-3 pr-11 pl-9 text-[15px] focus:border-clay-l/60 focus:ring-2 focus:ring-clay-l/20 focus:outline-none dark:bg-warm [&::-webkit-search-cancel-button]:appearance-none"
          />
          {!search && <DicaAtalho className="right-3.5" />}
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                searchRef.current?.focus();
              }}
              aria-label="Limpar busca"
              className="absolute top-1/2 right-0.5 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl text-faint transition-colors hover:text-ink"
            >
              <IconX size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Lista */}
      <div
        aria-busy={stale || undefined}
        className={`border border-mist divide-y divide-mist overflow-hidden rounded-xl transition-opacity duration-150 ${stale ? 'opacity-55' : ''}`}
      >
        {linhas.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <IconSearch size={32} className="mx-auto mb-3 text-mist" />
            <p className="text-[15px] text-faint sm:text-sm">
              {search ? `Nenhum pedido encontrado para "${search}".` : 'Nenhum pedido nessa categoria.'}
            </p>
            {search ? (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="border border-mist mt-4 inline-flex min-h-11 items-center rounded-full px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[13px]"
              >
                Limpar busca
              </button>
            ) : (
              filter !== 'todos' && (
                <button
                  type="button"
                  onClick={() => setFilter('todos')}
                  className="border border-mist mt-4 inline-flex min-h-11 items-center rounded-full px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[13px]"
                >
                  Ver todos os pedidos
                </button>
              )
            )}
          </div>
        ) : (
          linhas.map(({ order, sai }) => (
            // Linha inteira clicável (link "esticado" por cima); botões de ação
            // ficam acima dele com z-index. Saindo: fora do toque e do leitor.
            <div
              key={order.id}
              inert={sai || undefined}
              aria-hidden={sai || undefined}
              ref={sai ? el => animarSaida(el, order.id) : undefined}
              className="bg-white relative px-5 py-4 transition-colors hover:bg-paper active:bg-warm dark:bg-warm [&_button]:relative [&_button]:z-[1]"
            >
              {/* Linha principal */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  {/* Cliente + valor (valor fixo no canto, fora da linha que quebra) */}
                  <div className="flex items-start gap-3">
                    {(() => {
                      const name =
                        (order as Order & { customerName?: string }).customerName || customers[order.userId]?.name;
                      return name ? (
                        <p className="min-w-0 text-[16px] font-semibold break-words text-ink">{name}</p>
                      ) : null;
                    })()}
                    <span className="tabular-nums ml-auto shrink-0 text-[16px] font-bold text-ink">
                      {formatCurrency(order.totalCents)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`${BADGE[order.status] ?? 'badge'}`}>
                      {STATUS_LABEL[order.status] ?? order.status}
                    </span>
                    {order.cancelRequest && order.status !== 'cancelled' && (
                      <span className="badge-cancelled">Quer desistir</span>
                    )}
                    <span className="rounded-md bg-warm px-1.5 py-0.5 font-mono text-[13px] text-faint sm:text-[12px]">
                      #{order.id.slice(-8).toUpperCase()}
                    </span>
                  </div>
                  {/* Detalhes */}
                  {/* Uma frase só, separada por pontos: em três "colunas" soltas
                    a data, o pagamento e a cidade se misturavam ao quebrar a linha. */}
                  <p className="text-[15px] text-mid sm:text-[14px]">
                    {[
                      formatQuando(order.createdAt),
                      paymentLabel(order),
                      carrierLabel(order.delivery?.carrier),
                      order.address?.city ? `${order.address.city}, ${order.address.state}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {/* Itens */}
                  {order.items?.length > 0 && (
                    <p className="text-[15px] text-ink/80 sm:text-[14px]">
                      {order.items.map(i => `${i.quantity}x ${i.productName ?? i.productId}`).join(' · ')}
                    </p>
                  )}
                </div>

                <Link
                  href={`/painel/pedidos/${order.id}`}
                  aria-label={`Ver pedido #${order.id.slice(-8).toUpperCase()}`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center self-center rounded-full text-faint transition-colors after:absolute after:inset-0 after:content-[''] hover:bg-warm hover:text-ink"
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M9 18l6-6-6-6" />
                  </svg>
                </Link>
              </div>

              {/* CTA pago: texto em cima, botão largo embaixo (no celular não espreme). */}
              {order.status === 'paid' && (
                <div className="border mt-3 flex flex-col gap-2.5 rounded-xl border-clay-l/20 bg-clay-l/5 p-3 sm:flex-row sm:items-center">
                  <p className="flex-1 text-[15px] text-ink sm:text-[14px]">
                    <strong>Próximo passo:</strong> pegue as peças e toque no botão quando começar.
                  </p>
                  <button
                    onClick={() => markPreparing(order.id)}
                    disabled={updating === order.id}
                    aria-busy={updating === order.id || undefined}
                    className="min-h-12 shrink-0 rounded-full bg-clay px-5 text-[15px] font-bold text-paper transition-[background-color,transform] hover:bg-clay-d active:scale-[0.97] disabled:opacity-50"
                  >
                    <BusyLabel
                      busy={updating === order.id}
                      idle="Comecei a separar"
                      busyText="Atualizando…"
                      spinner="none"
                    />
                  </button>
                </div>
              )}

              {/* CTA separando */}
              {order.status === 'preparing' &&
                (() => {
                  const correios =
                    order.delivery?.carrier === 'correios_pac' || order.delivery?.carrier === 'correios_sedex';
                  const etiqueta = (
                    order.delivery as { prePostagem?: { codigoObjeto: string; coleta: boolean } } | undefined
                  )?.prePostagem;
                  return (
                    <div className="border mt-3 flex flex-col gap-2.5 rounded-xl border-ink/10 bg-ink/5 p-3 sm:flex-row sm:items-center">
                      <div className="flex-1">
                        <p className="text-[15px] font-semibold text-ink sm:text-[14px]">Próximo passo</p>
                        <p className="text-[15px] text-mid sm:text-[14px]">
                          {etiqueta ? (
                            <>
                              Etiqueta <span className="font-mono">{etiqueta.codigoObjeto}</span>.{' '}
                              {etiqueta.coleta
                                ? 'Quando os Correios coletarem, o pedido muda sozinho.'
                                : 'Quando postar na agência, o pedido muda sozinho.'}
                            </>
                          ) : correios ? (
                            'Falta gerar a etiqueta dos Correios.'
                          ) : order.delivery?.carrier === 'pickup' ? (
                            'Quando o cliente buscar, toque em Cliente retirou.'
                          ) : order.delivery?.carrier === 'uber_direct' ? (
                            'Embalou? Chame o motoboy.'
                          ) : (
                            'Quando postar, informe o código de rastreio.'
                          )}
                        </p>
                      </div>
                      {order.delivery?.carrier === 'uber_direct' || order.delivery?.carrier === 'pickup' ? (
                        <button
                          onClick={() => dispatch(order.id)}
                          disabled={dispatching === order.id}
                          aria-busy={dispatching === order.id || undefined}
                          className="min-h-12 shrink-0 rounded-full bg-ink px-5 text-[15px] font-bold text-paper transition-[background-color,transform] hover:bg-ink/80 active:scale-[0.97] disabled:opacity-50"
                        >
                          <BusyLabel
                            busy={dispatching === order.id}
                            idle={order.delivery?.carrier === 'pickup' ? 'Cliente retirou' : 'Chamar motoboy'}
                            busyText="Enviando…"
                            spinner="none"
                          />
                        </button>
                      ) : (
                        <Link
                          href={`/painel/pedidos/${order.id}`}
                          className="flex min-h-12 shrink-0 items-center justify-center rounded-full bg-ink px-5 text-[15px] font-bold text-paper transition-[background-color,transform] hover:bg-ink/80 active:scale-[0.97]"
                        >
                          {etiqueta ? 'Ver pedido' : correios ? 'Gerar etiqueta' : 'Informar rastreio'}
                        </Link>
                      )}
                    </div>
                  );
                })()}
            </div>
          ))
        )}
      </div>

      {hasMore && !search.trim() && (
        <button
          type="button"
          onClick={() => {
            setLoadingMore(true);
            setPageSize(n => n + PAGE);
          }}
          disabled={loadingMore}
          className="border border-mist bg-paper mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold text-mid transition-[background-color,color,transform] duration-150 hover:bg-warm hover:text-ink active:scale-[0.99] disabled:opacity-60 sm:text-[14px]"
        >
          {loadingMore ? (
            <>
              <span className="spinner-dark" />
              Carregando…
            </>
          ) : (
            'Carregar mais pedidos'
          )}
        </button>
      )}
      {hasMore && search.trim() && (
        <p className="mt-3 text-center text-[13px] text-faint sm:text-[12px]">
          A busca olha os pedidos já carregados.{' '}
          <button
            type="button"
            onClick={() => {
              setLoadingMore(true);
              setPageSize(n => n + PAGE);
            }}
            className="font-semibold text-clay underline underline-offset-2"
          >
            Carregar mais
          </button>
        </p>
      )}

      {/* Limpar cancelados */}
      {cancelledCount > 0 && (
        <div className="bg-paper border border-mist mt-8 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
          <p className="text-[15px] text-mid sm:text-[14px]">
            {cancelledCount} pedido{cancelledCount > 1 ? 's' : ''} cancelado{cancelledCount > 1 ? 's' : ''} na lista.
          </p>
          <button
            onClick={handleDeleteCancelled}
            className="border min-h-11 rounded-full border-red-200 px-4 text-[15px] font-semibold text-red-700 transition-colors hover:bg-red-50 sm:text-[14px] dark:border-red-500/40 dark:text-red-300 dark:hover:bg-red-500/10"
          >
            Apagar cancelados antigos
          </button>
        </div>
      )}

      <Toast
        open={!!aviso}
        duration={4000}
        onTimeout={() => setAviso(null)}
        resetKey={aviso}
        className="above-panel-tabbar-toast fixed right-4 left-4 z-50 sm:right-6 sm:left-auto sm:w-auto"
      >
        {aviso && (
          <div className="flex items-center gap-3 rounded-lg bg-ink px-5 py-3.5 text-[15px] font-semibold text-paper shadow-lg">
            <IconCheck size={16} className="shrink-0" />
            <span className="flex-1">{aviso}</span>
          </div>
        )}
      </Toast>
    </div>
  );
}
