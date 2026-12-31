'use client';
import { collection, query, where, orderBy, limit, onSnapshot } from 'firebase/firestore';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useState } from 'react';

import { EmptySuggestions } from '@/components/cart/EmptySuggestions';
import { PIXModal } from '@/components/checkout/PIXModal';
import { pedirLogin } from '@/components/layout/EntradaNoLogin';
import { useAuth } from '@/components/providers/AuthContext';
import { BackLink } from '@/components/ui/BackLink';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { CopyStatus, useCopyStatus } from '@/components/ui/CopyStatus';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconArrowRightShort, IconCheckDraw, IconFile } from '@/components/ui/Icon';
import { OrdersListSkeleton } from '@/components/ui/Skeleton';
import { SwapText } from '@/components/ui/SwapText';
import { Thumb } from '@/components/ui/Thumb';
import { setReturnTo } from '@/lib/auth/returnTo';
import { db } from '@/lib/firebase/db';
import { emptyGate, WAIT_FOR_SERVER } from '@/lib/firebase/snapshot.server';
import { useSafeReload } from '@/lib/hooks/useSafeReload';
import { forgetOrdersList, peekOrdersList, rememberOrdersList } from '@/lib/orders/listMemory';
import { statusLabel } from '@/lib/orders/pickupSteps';
import { requestNewPix } from '@/lib/orders/requestNewPix';
import { callApi } from '@/lib/platform/callApi';
import { userMessage } from '@/lib/platform/userMessage';
import { carrierName } from '@/lib/shipping/carriers';
import { formatCurrency, formatTsDateTime } from '@/lib/utils/format';
import type { Order } from '@/types';

import { BADGES, BADGE_TEXT, LABELS, OrdersHelp, PendingActions, ReviewLinks } from './OrdersListParts';

/** Pedidos por vez: antes vinham todos os da conta, a cada abertura. */
const PAGE = 20;

interface PixModalData {
  qrCode: string;
  copyPaste: string;
  orderId: string;
  totalCents: number;
  expiresAt?: string;
}

export default function OrdersPage() {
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
  const { reload, checking, offline } = useSafeReload();
  const [pageSize, setPageSize] = useState(() => restored?.pageSize ?? PAGE);
  // "Ver pedidos mais antigos" esperando a lista maior chegar.
  const [moreLoading, setMoreLoading] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      setReturnTo('/conta/pedidos');
      pedirLogin(router);
      return;
    }
    const gate = emptyGate(() => {
      setOL(false);
      setListError(true);
      setMoreLoading(false);
    });
    const stop = onSnapshot(
      query(collection(db, 'orders'), where('userId', '==', user.uid), orderBy('createdAt', 'desc'), limit(pageSize)),
      WAIT_FOR_SERVER,
      snap => {
        if (gate.holds(snap.empty, snap)) return;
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
    return () => {
      gate.stop();
      stop();
    };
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
      // Dois botões "Cancelar" lado a lado: o que fecha a pergunta diz o que
      // faz. O foco abre nele (ação perigosa, ver ConfirmDialog).
      cancelLabel: 'Não cancelar',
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

      <div className="container-shop grid items-start gap-8 py-6 pb-20 sm:py-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-12 imenso:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0">
          {listError ? (
            <div
              role="alert"
              className="border flex items-center justify-between gap-3 rounded-2xl border-red-200 bg-red-50 px-4 py-4 text-sm text-red-700"
            >
              <span>
                {offline
                  ? 'Ainda sem internet. Espere o sinal voltar e toque de novo.'
                  : 'Não foi possível carregar seus pedidos. Verifique sua conexão.'}
              </span>
              <button
                type="button"
                onClick={reload}
                disabled={checking}
                className="shrink-0 text-xs font-semibold underline underline-offset-2"
              >
                Tentar de novo
              </button>
            </div>
          ) : loading || ordersLoading ? (
            <OrdersListSkeleton />
          ) : orders.length === 0 ? (
            <>
              <EmptyState
                icon={<IconFile size={40} strokeWidth={1.2} strokeLinejoin="miter" />}
                title="Nenhum pedido ainda"
                description="Quando você fizer uma compra, ela vai aparecer aqui."
                actions={[{ label: 'Ver produtos', href: '/produtos' }]}
              />
              <EmptySuggestions />
            </>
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
                        <span
                          className={`${BADGES[order.status] ?? 'badge'} ${BADGE_TEXT} mt-2.5 whitespace-nowrap sm:!hidden`}
                        >
                          {statusLabel(LABELS, order) ?? 'Em andamento'}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`${BADGES[order.status] ?? 'badge'} ${BADGE_TEXT} !hidden shrink-0 whitespace-nowrap sm:!inline-flex`}
                    >
                      {statusLabel(LABELS, order) ?? 'Em andamento'}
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
                  {order.status === 'delivered' && <ReviewLinks order={order} />}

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
                        {copiedId === order.id && <IconCheckDraw size={11} strokeWidth={3} />}
                        <SwapText show={copiedId === order.id ? 'Copiado' : 'Copiar'} options={['Copiar', 'Copiado']} />
                      </button>
                    </div>
                  )}

                  {/* ── Ações para pedido pendente ── */}
                  {(order.status === 'pending_payment' || order.status === 'payment_expired') && (
                    <PendingActions
                      order={order}
                      error={actionError[order.id]}
                      busy={actionOrderId === order.id}
                      onPay={() => handlePayNow(order)}
                      onCancel={() => handleCancel(order)}
                      onClearError={() => setActionError(e => ({ ...e, [order.id]: '' }))}
                    />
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
                      <IconArrowRightShort
                        size={12}
                        strokeWidth={2}
                        className="transition-transform duration-150 group-hover:translate-x-0.5"
                      />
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

        <OrdersHelp />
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
