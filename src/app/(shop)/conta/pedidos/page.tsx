'use client';
import { collection, query, where, orderBy, limit, onSnapshot } from 'firebase/firestore';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useState } from 'react';

import { PIXModal } from '@/components/checkout/PIXModal';
import { useAuth } from '@/components/providers/AuthContext';
import { BackLink } from '@/components/ui/BackLink';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { CopyStatus, useCopyStatus } from '@/components/ui/CopyStatus';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconAlert } from '@/components/ui/Icon';
import { OrdersListSkeleton } from '@/components/ui/Skeleton';
import { SwapText } from '@/components/ui/SwapText';
import { Thumb } from '@/components/ui/Thumb';
import { setReturnTo } from '@/lib/auth/returnTo';
import { db } from '@/lib/firebase/db';
import { forgetOrdersList, peekOrdersList, rememberOrdersList } from '@/lib/orders/listMemory';
import { hasValidPix } from '@/lib/orders/pendingPayment';
import { requestNewPix } from '@/lib/orders/requestNewPix';
import { callApi } from '@/lib/platform/callApi';
import { userMessage } from '@/lib/platform/userMessage';
import { carrierName } from '@/lib/shipping/carriers';
import { formatCurrency, formatTsDateTime } from '@/lib/utils/format';
import type { Order } from '@/types';

const BADGES: Record<string, string> = {
  pending_payment: 'badge-pending',
  payment_expired: 'badge-pending',
  paid: 'badge-paid',
  preparing: 'badge-preparing',
  shipped: 'badge-shipped',
  delivered: 'badge-delivered',
  cancelled: 'badge-cancelled',
};
const LABELS: Record<string, string> = {
  pending_payment: 'Aguardando pagamento',
  payment_expired: 'PIX expirado',
  paid: 'Pago',
  preparing: 'Em preparo',
  shipped: 'A caminho',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
};

/** Pedidos por vez: antes vinham todos os da conta, a cada abertura. */
const PAGE = 20;

interface PixModalData {
  qrCode: string;
  copyPaste: string;
  orderId: string;
  totalCents: number;
  expiresAt?: string;
}

export default function PedidosPage() {
  // Quem comprou sem cadastro também vê os pedidos deste aparelho (antes
  // "Meus pedidos" mandava o convidado para um login que ele não tem).
  const { buyer: user, isGuest, loading } = useAuth();
  const router = useRouter();
  // Voltando de um pedido: a lista que estava na tela (lib/orders/listMemory).
  const [restored] = useState(() => peekOrdersList(user?.uid));
  const [orders, setOrders] = useState<Order[]>(() => restored?.orders ?? []);
  const [ordersLoading, setOL] = useState(!restored);
  const [pixModal, setPixModal] = useState<PixModalData | null>(null);
  const [actionOrderId, setActionOId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<Record<string, string>>({});
  // "Copiado" no botão e o aviso ao leitor de tela numa região viva própria
  // (antes o aria-live ficava no próprio botão e o leitor não lia).
  const { copied: copiedId, message: copyMessage, copy } = useCopyStatus();
  const [listError, setListError] = useState(false);
  const [pageSize, setPageSize] = useState(() => restored?.pageSize ?? PAGE);
  // "Ver pedidos mais antigos" esperando a lista maior chegar.
  const [moreLoading, setMoreLoading] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      setReturnTo('/conta/pedidos');
      router.replace('/entrar');
      return;
    }
    return onSnapshot(
      query(collection(db, 'orders'), where('userId', '==', user.uid), orderBy('createdAt', 'desc'), limit(pageSize)),
      snap => {
        setOrders(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Order));
        setOL(false);
        setListError(false);
        setMoreLoading(false);
      },
      () => {
        setOL(false);
        setListError(true);
        setMoreLoading(false);
      },
    );
  }, [user, loading, router, pageSize]);

  // Mesma rolagem de antes de abrir o pedido. Lida aqui, e não só na
  // montagem: o Next guarda a página escondida e só a mostra de novo, e aí
  // só os efeitos rodam. A navegação leva a página ao topo logo depois,
  // então confere por alguns quadros (para se a pessoa rolar ou tocar).
  const uid = user?.uid;
  useLayoutEffect(() => {
    const m = peekOrdersList(uid);
    forgetOrdersList();
    if (!m) return;
    let frames = 0;
    let id = 0;
    const quit = () => {
      frames = Infinity;
    };
    const tick = () => {
      if (frames++ > 24) return;
      if (Math.abs(window.scrollY - m.y) > 2) window.scrollTo(0, m.y);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    const opts = { passive: true, once: true } as const;
    window.addEventListener('wheel', quit, opts);
    window.addEventListener('touchstart', quit, opts);
    window.addEventListener('keydown', quit, opts);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener('wheel', quit);
      window.removeEventListener('touchstart', quit);
      window.removeEventListener('keydown', quit);
    };
  }, [uid]);

  async function handlePayNow(order: Order) {
    if (!user) return;
    setActionOId(order.id);
    setActionError(e => ({ ...e, [order.id]: '' }));
    try {
      const data = await requestNewPix(order.id);
      setPixModal({
        qrCode: data.qrCode,
        copyPaste: data.copyPaste,
        orderId: order.id,
        totalCents: data.totalCents ?? order.totalCents,
        expiresAt: data.expiresAt,
      });
    } catch (err) {
      setActionError(e => ({ ...e, [order.id]: userMessage(err) }));
    } finally {
      setActionOId(null);
    }
  }

  async function handleCancel(order: Order) {
    if (!user) return;
    const { confirmed } = await confirmDialog({
      message: 'Cancelar este pedido?',
      detail: 'Esta ação não pode ser desfeita.',
      confirmLabel: 'Cancelar pedido',
      // Dois botões "Cancelar" lado a lado: o que fecha a pergunta diz o que faz.
      cancelLabel: 'Manter o pedido',
      variant: 'danger',
    });
    if (!confirmed) return;
    setActionOId(order.id);
    setActionError(e => ({ ...e, [order.id]: '' }));
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/cancel`, { method: 'POST' });
      if (!res.ok) throw new Error(data.error ?? 'Não foi possível cancelar. Tente de novo.');
    } catch (err) {
      setActionError(e => ({ ...e, [order.id]: userMessage(err) }));
    } finally {
      setActionOId(null);
    }
  }

  return (
    <div>
      <CopyStatus message={copyMessage} />
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop flex items-end justify-between gap-4 py-6 sm:py-8">
          <div>
            {!isGuest && <BackLink href="/conta">Área do cliente</BackLink>}
            <h1 className="font-display text-[1.9rem] leading-[1.05] font-normal tracking-[-0.015em] text-ink sm:text-4xl">
              Meus pedidos
            </h1>
            {isGuest && (
              <p className="mt-2 max-w-[52ch] text-[13px] leading-relaxed text-mid">
                Compras sem cadastro feitas neste aparelho.{' '}
                <Link
                  href="/cadastro"
                  onClick={() => setReturnTo('/conta/pedidos')}
                  className="font-semibold text-clay underline underline-offset-4 hover:text-ink"
                >
                  Crie sua conta
                </Link>{' '}
                com o mesmo e-mail para vê-las em qualquer lugar.
              </p>
            )}
          </div>
          {!isGuest && (
            <Link
              href="/perfil"
              className="border mb-1 inline-flex h-11 shrink-0 items-center rounded-full border-mist-d px-4 text-[13px] font-medium text-mid transition-colors hover:border-ink hover:bg-paper hover:text-ink"
            >
              Meus dados
            </Link>
          )}
        </div>
      </div>

      <div className="container-shop grid items-start gap-8 py-6 pb-20 sm:py-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-12">
        <div className="min-w-0">
          {listError ? (
            <div
              role="alert"
              className="border flex items-center justify-between gap-3 rounded-2xl border-red-200 bg-red-50 px-4 py-4 text-sm text-red-700"
            >
              <span>Não foi possível carregar seus pedidos. Verifique sua conexão.</span>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="shrink-0 text-xs font-semibold underline underline-offset-2"
              >
                Tentar de novo
              </button>
            </div>
          ) : loading || ordersLoading ? (
            <OrdersListSkeleton />
          ) : orders.length === 0 ? (
            <EmptyState
              icon={
                <svg
                  aria-hidden="true"
                  width="40"
                  height="40"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                >
                  <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
              }
              title="Nenhum pedido ainda"
              description="Quando você fizer uma compra, ela vai aparecer aqui."
              actions={[{ label: 'Ver produtos', href: '/produtos' }]}
            />
          ) : (
            <div className="flex flex-col gap-4">
              {orders.map(order => (
                <div key={order.id} className="border border-mist bg-paper overflow-hidden rounded-2xl">
                  {/* Header do pedido */}
                  <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-4 sm:px-6 sm:pt-6">
                    <div className="flex items-start gap-4">
                      {/* Thumbnail do primeiro item */}
                      {order.items[0]?.image && (
                        <div className="border relative h-[60px] w-12 shrink-0 overflow-hidden rounded-lg border-mist/60 bg-warm">
                          <Thumb src={order.items[0].image} alt={order.items[0].productName} />
                          {order.items.length > 1 && (
                            <span className="absolute -right-0.5 -bottom-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-ink/80 text-[9px] font-bold text-paper">
                              +{order.items.length - 1}
                            </span>
                          )}
                        </div>
                      )}
                      <div>
                        <p className="mb-1 font-mono text-[11px] text-faint">#{order.id.slice(-8).toUpperCase()}</p>
                        <p className="font-display text-xl text-ink sm:text-2xl">{formatCurrency(order.totalCents)}</p>
                        <p className="mt-1 text-[11px] whitespace-nowrap text-faint">
                          {order.createdAt ? formatTsDateTime(order.createdAt) : '-'}
                        </p>
                        {/* No celular o selo vai embaixo: do lado ele quebrava
                          em duas linhas e espremia a data. */}
                        <span className={`${BADGES[order.status] ?? 'badge'} mt-2.5 whitespace-nowrap sm:!hidden`}>
                          {LABELS[order.status] ?? 'Em andamento'}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`${BADGES[order.status] ?? 'badge'} !hidden shrink-0 whitespace-nowrap sm:!inline-flex`}
                    >
                      {LABELS[order.status] ?? 'Em andamento'}
                    </span>
                  </div>

                  {/* Itens */}
                  <div className="border-mist flex flex-col gap-2 border-t px-5 py-4 sm:px-6">
                    {order.items.map(item => (
                      <div
                        key={item.note ? `${item.sku}::${item.note}` : item.sku}
                        className="flex justify-between text-sm text-mid"
                      >
                        <span className="mr-4 truncate font-medium text-ink">{item.productName}</span>
                        <span className="shrink-0">
                          {item.quantity}× {formatCurrency(item.unitPrice)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* CTA de avaliação, só em pedidos entregues */}
                  {order.status === 'delivered' && (
                    <div className="border-mist flex flex-col gap-2 border-t px-5 py-3.5 sm:px-6">
                      <p className="text-[12px] text-mid">Gostou? Conte o que achou:</p>
                      <div className="flex flex-wrap gap-2">
                        {/* Um por produto (o mesmo produto em dois tamanhos é uma avaliação só). */}
                        {order.items
                          .filter((it, i, all) => all.findIndex(o => o.productId === it.productId) === i)
                          .map(item => (
                            <Link
                              key={item.productId}
                              href={`/produtos/${item.productId}#avaliacoes`}
                              className="border inline-flex h-11 max-w-full items-center gap-1.5 rounded-full border-mist-d px-3.5 text-[12.5px] text-ink transition-colors hover:border-clay hover:text-clay"
                            >
                              <svg
                                width="13"
                                height="13"
                                viewBox="0 0 24 24"
                                fill="currentColor"
                                aria-hidden="true"
                                className="shrink-0 text-clay"
                              >
                                <path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" />
                              </svg>
                              <span className="truncate">Avaliar {item.productName}</span>
                            </Link>
                          ))}
                      </div>
                    </div>
                  )}

                  {/* Rastreio inline com copiar */}
                  {order.delivery?.trackingCode && (
                    <div className="border-mist flex items-center justify-between gap-3 border-t px-5 py-3 sm:px-6">
                      <div className="flex min-w-0 items-center gap-2 text-[12px] text-mid">
                        <svg
                          aria-hidden="true"
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          className="shrink-0 text-faint"
                        >
                          <rect x="1" y="3" width="15" height="13" />
                          <path d="M16 8h4l3 3v5h-7V8zM5.5 21a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM18.5 21a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" />
                        </svg>
                        {order.delivery.carrier && (
                          <span className="shrink-0 text-faint">{carrierName(order.delivery.carrier)} ·</span>
                        )}
                        <span className="truncate font-mono font-semibold text-ink">{order.delivery.trackingCode}</span>
                      </div>
                      <button
                        onClick={() => {
                          void copy(order.delivery!.trackingCode!, order.id, {
                            ok: 'Código de rastreio copiado',
                            fail: 'Não deu para copiar. Selecione o código e copie.',
                          });
                        }}
                        aria-label={`Copiar código de rastreio ${order.delivery.trackingCode}`}
                        className="-mr-2 inline-flex min-h-11 shrink-0 items-center gap-1 px-2 text-[11px] font-semibold text-clay transition-colors hover:text-clay-d"
                      >
                        {copiedId === order.id && (
                          <svg
                            aria-hidden="true"
                            width="11"
                            height="11"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <polyline className="check-draw" points="20 6 9 17 4 12" />
                          </svg>
                        )}
                        <SwapText show={copiedId === order.id ? 'Copiado' : 'Copiar'} options={['Copiar', 'Copiado']} />
                      </button>
                    </div>
                  )}

                  {/* ── Ações para pedido pendente ── */}
                  {(order.status === 'pending_payment' || order.status === 'payment_expired') && (
                    <div className="border-t border-amber-100 bg-amber-50 px-5 py-4 sm:px-6">
                      <div className="mb-3 flex items-start gap-3">
                        <IconAlert size={16} className="mt-0.5 shrink-0 text-amber-500" />
                        <p className="text-xs leading-relaxed text-amber-700">
                          {order.status === 'payment_expired'
                            ? 'O PIX deste pedido expirou. Gere um novo código para pagar.'
                            : hasValidPix(order)
                              ? 'Este pedido está aguardando pagamento. O PIX ainda vale: abra para pagar ou cancele se não quiser mais.'
                              : 'Este pedido está aguardando pagamento. Gere o PIX para pagar ou cancele se não quiser mais.'}
                        </p>
                      </div>

                      {actionError[order.id] && (
                        <p role="alert" className="mb-3 animate-fade-in text-xs text-red-700">
                          {actionError[order.id]}
                        </p>
                      )}

                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => handlePayNow(order)}
                          disabled={actionOrderId === order.id}
                          className="btn-clay min-h-11 px-5 py-2.5 text-xs font-semibold tracking-wide"
                        >
                          <BusyLabel
                            busy={actionOrderId === order.id}
                            busyText="Gerando…"
                            idle={order.status === 'payment_expired' ? 'Gerar novo PIX' : 'Pagar agora'}
                          />
                        </button>
                        <button
                          onClick={() => handleCancel(order)}
                          disabled={actionOrderId === order.id}
                          className="inline-flex min-h-11 items-center px-1 text-xs font-medium text-mid underline underline-offset-2 transition-colors hover:text-red-600 disabled:opacity-50"
                        >
                          Cancelar pedido
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Link para detalhe (também no aguardando pagamento: antes não
                    havia como abrir o pedido por aqui para ver itens e endereço). */}
                  <div className="border-mist border-t px-5 py-1 sm:px-6">
                    <Link
                      href={`/pedidos/${order.id}`}
                      onClick={() => {
                        if (user) rememberOrdersList({ uid: user.uid, orders, pageSize, y: window.scrollY });
                      }}
                      className="group inline-flex min-h-11 items-center gap-1 text-xs font-medium text-mid transition-colors hover:text-clay"
                    >
                      Ver detalhes
                      <svg
                        aria-hidden="true"
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="transition-transform duration-150 group-hover:translate-x-0.5"
                      >
                        <path d="M5 12h14M13 6l6 6-6 6" />
                      </svg>
                    </Link>
                  </div>
                </div>
              ))}
              {orders.length >= pageSize && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreLoading(true);
                    setPageSize(n => n + PAGE);
                  }}
                  disabled={moreLoading}
                  aria-busy={moreLoading}
                  className="border border-mist bg-paper inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl text-[13px] font-semibold text-mid transition-colors hover:bg-warm hover:text-ink disabled:cursor-wait"
                >
                  <BusyLabel busy={moreLoading} idle="Ver pedidos mais antigos" busyText="Carregando…" spinner="dark" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Lateral no desktop: ajuda pós-compra (antes o terço direito ficava vazio) */}
        <aside className="sticky top-24 hidden flex-col gap-4 lg:flex">
          <div className="border border-mist rounded-3xl bg-warm/40 p-6">
            <p className="font-display text-[1.25rem] leading-tight text-ink">Precisa de ajuda?</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-mid">
              Dúvida sobre entrega, troca ou pagamento? A gente resolve.
            </p>
            <ul className="mt-5 flex flex-col gap-1">
              {[
                { href: '/trocas-e-devolucoes', label: 'Trocas e devoluções' },
                { href: '/guia-de-tamanhos', label: 'Guia de tamanhos' },
                { href: '/sobre', label: 'Falar com a loja' },
              ].map(l => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    className="group -mx-3 flex items-center justify-between rounded-xl px-3 py-2.5 text-[13.5px] text-ink transition-colors hover:bg-paper"
                  >
                    {l.label}
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      aria-hidden="true"
                      className="text-faint transition-transform duration-200 group-hover:translate-x-0.5"
                    >
                      <path d="M5 12h14M13 6l6 6-6 6" />
                    </svg>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      {/* Modal PIX gerado via "Pagar agora" */}
      {pixModal && (
        <PIXModal
          qrCode={pixModal.qrCode}
          copyPaste={pixModal.copyPaste}
          orderId={pixModal.orderId}
          totalCents={pixModal.totalCents}
          expiresAt={pixModal.expiresAt}
          onClose={() => setPixModal(null)}
        />
      )}
    </div>
  );
}
