'use client';
import { collection, query, orderBy, onSnapshot, where, limit } from 'firebase/firestore';
import { useEffect, useLayoutEffect, useState, useMemo, useRef } from 'react';

import { CorreiosBatchBar } from '@/components/panel/CorreiosBatchBar';
import { OrdersSkeleton } from '@/components/panel/PanelAreaSkeletons';
import { PanelErrorState } from '@/components/panel/PanelErrorState';
import { PanelToast } from '@/components/panel/PanelToast';
import { useSearchShortcut } from '@/components/panel/SearchShortcut';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconAlert } from '@/components/ui/Icon';
import { LoadFailed } from '@/components/ui/LoadFailed';
import { db } from '@/lib/firebase/db';
import { emptyGate, WAIT_FOR_SERVER } from '@/lib/firebase/snapshot.server';
import { useClientValue } from '@/lib/hooks/useClientOnly';
import { callApi } from '@/lib/platform/callApi';
import type { Order } from '@/types';

import { confirmDispatch } from './confirmDispatch';
import {
  ACTIVE_STATUSES,
  CancelledBar,
  FILTERS,
  LoadMore,
  OrderFilters,
  OrderSearch,
  OrdersEmpty,
  TO_SHIP,
} from './OrderControls';
import { OrderRow, paidTodayCount, STATUS_LABEL } from './OrderRow';
import { sendPickupReady } from './pickupReady';
import { animateRowExit } from './rowExit';

function readStatusFilter() {
  const s = new URLSearchParams(window.location.search).get('status');
  if (s && TO_SHIP.includes(s)) return 'enviar';
  return s && FILTERS.some(f => f.id === s) ? s : 'todos';
}

const PAGE = 50;

export default function PanelOrders() {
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
  useSearchShortcut(searchRef);
  // Filtro da última resposta do servidor. Trocou de aba e a lista nova
  // ainda não chegou: a antiga fica apagada (e não parece já ser a nova).
  const [shownFilter, setShownFilter] = useState<string | null>(null);
  // Aba que não respondeu: só a lista dela avisa, as outras seguem abrindo.
  const [unanswered, setUnanswered] = useState<string | null>(null);
  const stale = shownFilter !== null && shownFilter !== filter;
  const [dispatching, setDispatching] = useState<string | null>(null);
  const [updating, setUpdating] = useState<string | null>(null);
  // Aviso depois de despachar daqui: o pedido sai da aba e a pessoa vê
  // para onde ele foi (antes só sumia da lista).
  const [notice, setNotice] = useState<string | null>(null);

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
          ? query(base, where('status', 'in', TO_SHIP), orderBy('createdAt', 'desc'), limit(pageSize))
          : query(base, where('status', '==', filter), orderBy('createdAt', 'desc'), limit(pageSize));
    // Aba nunca aberta neste aparelho, sem sinal: vazio não é "nenhum pedido".
    const gate = emptyGate(() => {
      setPage([]);
      setHasMore(false);
      setShownFilter(filter);
      setUnanswered(filter);
      setLoading(false);
      setLoadingMore(false);
    });
    const stop = onSnapshot(
      q,
      WAIT_FOR_SERVER,
      snap => {
        if (gate.holds(snap.empty, snap)) return;
        setUnanswered(null);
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
    return () => {
      gate.stop();
      stop();
    };
  }, [filter, pageSize]);

  // Junta os dois conjuntos (sem repetir) na ordem do mais novo pro mais antigo.
  const orders = useMemo(() => {
    const byId = new Map<string, Order>();
    for (const o of page) byId.set(o.id, o);
    if (filter === 'todos' || filter === 'enviar' || ACTIVE_STATUSES.includes(filter)) {
      for (const o of active) {
        if (filter === 'todos' || o.status === filter || (filter === 'enviar' && TO_SHIP.includes(o.status))) {
          byId.set(o.id, o);
        }
      }
    }
    const ts = (o: Order) => {
      const d = o.createdAt as unknown;
      if (d && typeof d === 'object' && 'seconds' in (d as object)) return (d as { seconds: number }).seconds * 1000;
      return Date.parse(String(d ?? '')) || 0;
    };
    const list = Array.from(byId.values());
    // Para enviar: o que já está sendo separado primeiro, depois os pagos;
    // dentro de cada um, o mais antigo primeiro (quem pagou antes sai antes).
    if (filter === 'enviar') {
      const rank = (o: Order) => (o.status === 'preparing' ? 0 : 1);
      return list.sort((a, b) => rank(a) - rank(b) || ts(a) - ts(b));
    }
    return list.sort((a, b) => ts(b) - ts(a));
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

  async function pickupReady(orderId: string) {
    setDispatching(orderId);
    await sendPickupReady(orderId);
    setDispatching(null);
  }

  // Só Uber Direct e retirada despacham por aqui; Correios/Jadlog precisam
  // do código de rastreio, que é informado no detalhe do pedido.
  async function dispatch(orderId: string, forceOverspend = false) {
    const carrier = orders.find(o => o.id === orderId)?.delivery?.carrier;
    if (!forceOverspend && !(await confirmDispatch(carrier))) return;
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
        setNotice(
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
  const [leaving, setLeaving] = useState<Array<{ order: Order; index: number }>>([]);
  const previous = useRef<{ chave: string; lista: Order[] }>({ chave: '', lista: [] });
  useLayoutEffect(() => {
    const key = `${shownFilter}|${filter}|${search}`;
    const prev = previous.current;
    previous.current = { chave: key, lista: filtered };
    if (prev.chave !== key) return;
    const ids = new Set(filtered.map(o => o.id));
    const removedRows = prev.lista.flatMap((order, index) => (ids.has(order.id) ? [] : [{ order, index }]));
    if (removedRows.length === 0 || removedRows.length > 5) return;
    setLeaving(s => [...s.filter(g => !removedRows.some(n => n.order.id === g.order.id)), ...removedRows]);
  }, [filtered, shownFilter, filter, search]);
  const rows = useMemo(() => {
    const ids = new Set(filtered.map(o => o.id));
    const out = filtered.map(order => ({ order, sai: false }));
    for (const g of [...leaving].sort((a, b) => a.index - b.index)) {
      if (!ids.has(g.order.id)) out.splice(Math.min(g.index, out.length), 0, { order: g.order, sai: true });
    }
    return out;
  }, [filtered, leaving]);
  const animateExit = (el: HTMLDivElement | null, id: string) =>
    animateRowExit(el, () => setLeaving(s => s.filter(g => g.order.id !== id)));

  const needActionCount = active.filter(o => o.status === 'paid').length;
  const cancelledCount = orders.filter(o => o.status === 'cancelled').length;
  // Mesmo critério do início: pagos hoje (antes contava também cancelados
  // e PIX não pagos criados hoje, e os dois números não batiam).
  const todayCount = paidTodayCount([...active, ...page]);

  if (loading) return <OrdersSkeleton />;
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
            className="min-h-12 shrink-0 rounded-full bg-clay px-4 text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-clay-d active:scale-[0.96] sm:text-[14px]"
          >
            Ver quais
          </button>
        </div>
      )}

      <CorreiosBatchBar orders={active} />

      {/* Filtros + Busca */}
      <div className="mb-5 flex flex-col gap-3">
        <OrderFilters active={active} filter={filter} setFilter={setFilter} />

        {/* Busca */}
        <OrderSearch search={search} setSearch={setSearch} searchRef={searchRef} />
      </div>

      {/* Lista */}
      <div
        aria-busy={stale || undefined}
        className={`border border-mist divide-y divide-mist overflow-hidden rounded-xl transition-opacity duration-150 ${stale ? 'opacity-55' : ''}`}
      >
        {rows.length === 0 && unanswered === filter ? (
          <div className="p-5">
            <LoadFailed what="estes pedidos" onRetry={() => window.location.reload()} />
          </div>
        ) : rows.length === 0 ? (
          <OrdersEmpty search={search} setSearch={setSearch} filter={filter} setFilter={setFilter} />
        ) : (
          rows.map(({ order, sai }) => (
            <OrderRow
              key={order.id}
              order={order}
              sai={sai}
              customerName={customers[order.userId]?.name}
              updating={updating === order.id}
              dispatching={dispatching === order.id}
              onPrepare={() => markPreparing(order.id)}
              onDispatch={() => dispatch(order.id)}
              onPickupReady={() => pickupReady(order.id)}
              rowRef={sai ? el => animateExit(el, order.id) : undefined}
            />
          ))
        )}
      </div>

      {hasMore && (
        <LoadMore
          searching={!!search.trim()}
          loadingMore={loadingMore}
          onMore={() => {
            setLoadingMore(true);
            setPageSize(n => n + PAGE);
          }}
        />
      )}

      {/* Limpar cancelados */}
      {cancelledCount > 0 && <CancelledBar count={cancelledCount} onDelete={handleDeleteCancelled} />}

      <PanelToast msg={notice} onDone={() => setNotice(null)} />
    </div>
  );
}
