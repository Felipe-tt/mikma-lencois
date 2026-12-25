'use client';
import { doc, onSnapshot } from 'firebase/firestore';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { SwapNote } from '@/components/cart/SwapNote';
import { PixPayBlock, PaidCheck, PIXModal } from '@/components/checkout/PIXModal';
import { useChristmas } from '@/components/christmas/ChristmasContext';
import { DesistirCard } from '@/components/order/DesistirCard';
import { GoogleReviewsOptIn } from '@/components/order/GoogleReviewsOptIn';
import { GuestOrderAccess } from '@/components/order/GuestOrderAccess';
import { OrderPageSkeleton } from '@/components/order/OrderPageSkeleton';
import { ReturnRequestCard } from '@/components/order/ReturnRequestCard';
import { TrackingTimeline } from '@/components/tracking/TrackingTimeline';
import { UberDeliveryProof } from '@/components/tracking/UberDeliveryProof';
import { UberTracking } from '@/components/tracking/UberTracking';
import { useUberSync } from '@/components/tracking/useUberSync';
import { BackLink } from '@/components/ui/BackLink';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { CopyStatus, useCopyStatus } from '@/components/ui/CopyStatus';
import { SwapText } from '@/components/ui/SwapText';
import { Thumb } from '@/components/ui/Thumb';
import { toAddress, streetLine } from '@/lib/address';
import { trackPurchase } from '@/lib/analytics';
import { useAuth } from '@/lib/auth/AuthContext';
import { guestAccessUid, openGuestAccess } from '@/lib/auth/guestAccessClient';
import { setReturnTo } from '@/lib/auth/returnTo';
import { groupConsecutiveDays, parseBusinessHours } from '@/lib/business-hours';
import { callApi } from '@/lib/callApi';
import { carrierName, trackingUrl, isCorreios } from '@/lib/carriers';
import { db } from '@/lib/firebase/db';
import { aguardaServidor, ESPERA_SERVIDOR } from '@/lib/firebase/snapshotServidor';
import { useNow } from '@/lib/hooks/useClientOnly';
import { maskCep } from '@/lib/masks';
import { nfeDocUrl } from '@/lib/nfe/links';
import { customerTimeline, customerCancelReason } from '@/lib/orders/customerTimeline';
import { markOrderDetail } from '@/lib/orders/listMemory';
import { orderBreakdown, type OrderBreakdownInput } from '@/lib/orders/orderBreakdown';
import { requestNewPix, type NewPix } from '@/lib/orders/requestNewPix';
import { fetchPublicSettings } from '@/lib/publicSettings';
import { userMessage } from '@/lib/userMessage';
import { formatCurrency, formatTs, formatTsDateTime } from '@/lib/utils/format';
import { variantLabel } from '@/lib/variantLabel';
import { storeWhatsapp } from '@/lib/whatsapp';
import type { Order, OrderStatus } from '@/types';

// ─── Status steps ─────────────────────────────────────────────────────────────

// SVG ícones para cada step do progresso (sem emojis)
function StepIcon({ status, active }: { status: OrderStatus; active: boolean }) {
  const cls = `w-4 h-4 ${active ? 'stroke-clay-l' : 'stroke-faint-l'}`;
  const base = {
    fill: 'none' as const,
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (status === 'pending_payment') {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    );
  }
  if (status === 'paid') {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <rect x="1" y="4" width="22" height="16" rx="2" />
        <line x1="1" y1="10" x2="23" y2="10" />
      </svg>
    );
  }
  if (status === 'preparing') {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z" />
        <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
        <line x1="12" y1="22.08" x2="12" y2="12" />
      </svg>
    );
  }
  if (status === 'shipped') {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <rect x="1" y="3" width="15" height="13" />
        <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
        <circle cx="5.5" cy="18.5" r="2.5" />
        <circle cx="18.5" cy="18.5" r="2.5" />
      </svg>
    );
  }
  if (status === 'delivered') {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <polyline points="20 6 9 17 4 12" />
      </svg>
    );
  }
  return null;
}

// SVG ícones para timeline interna — sempre currentColor, a cor vem do
// badge (mesmo padrão da timeline do painel, ver TIMELINE_ICON_COMP em
// /painel/pedidos/[id]/page.tsx).
function TimelineIcon({ status }: { status: string }) {
  const base = {
    fill: 'none' as const,
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  const cls = 'w-4 h-4';
  if (status === 'created') {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <path d="M6 2 3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" />
        <line x1="3" y1="6" x2="21" y2="6" />
        <path d="M16 10a4 4 0 01-8 0" />
      </svg>
    );
  }
  if (status === 'payment_initiated' || status === 'pending_payment') {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    );
  }
  if (status === 'payment_confirmed' || status === 'paid') {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <rect x="1" y="4" width="22" height="16" rx="2" />
        <line x1="1" y1="10" x2="23" y2="10" />
      </svg>
    );
  }
  if (status === 'payment_expired') {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="8" x2="12" y2="12" />
        <line x1="12" y1="16" x2="12.01" y2="16" />
      </svg>
    );
  }
  if (status === 'payment_failed') {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </svg>
    );
  }
  if (status === 'preparing') {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z" />
      </svg>
    );
  }
  if (status === 'shipped') {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <rect x="1" y="3" width="15" height="13" />
        <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
        <circle cx="5.5" cy="18.5" r="2.5" />
        <circle cx="18.5" cy="18.5" r="2.5" />
      </svg>
    );
  }
  if (status === 'delivered') {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <polyline points="20 6 9 17 4 12" />
      </svg>
    );
  }
  if (status === 'cancelled') {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={cls} fill="currentColor">
      <circle cx="12" cy="12" r="4" />
    </svg>
  );
}

// Mesma paleta usada na timeline do painel (TIMELINE_TONE em
// /painel/pedidos/[id]/page.tsx) — fundo pastel + texto colorido, não
// círculo sólido. Só o evento mais recente usa a cor do status; os
// anteriores ficam neutros, evita efeito confete numa lista longa.
const TIMELINE_TONE: Record<string, string> = {
  created: 'bg-stone-100 text-stone-500',
  payment_initiated: 'bg-warm text-mid',
  payment_confirmed: 'bg-emerald-50 text-emerald-700',
  payment_expired: 'bg-amber-50 text-amber-700',
  payment_failed: 'bg-red-50 text-red-700',
  pending_payment: 'bg-amber-50 text-amber-700',
  paid: 'bg-emerald-50 text-emerald-700',
  preparing: 'bg-clay/10 text-clay',
  shipped: 'bg-clay/10 text-clay',
  delivery_cancelled: 'bg-amber-50 text-amber-700',
  delivered: 'bg-emerald-50 text-emerald-700',
  cancelled: 'bg-red-50 text-red-700',
};
const TIMELINE_TONE_MUTED = 'bg-warm text-faint ring-1 ring-inset ring-mist';

const STATUS_STEPS: Array<{ status: OrderStatus; label: string }> = [
  { status: 'pending_payment', label: 'Aguardando pagamento' },
  { status: 'paid', label: 'Pagamento confirmado' },
  { status: 'preparing', label: 'Em preparação' },
  { status: 'shipped', label: 'A caminho' },
  { status: 'delivered', label: 'Entregue' },
];

function stepIndex(status: OrderStatus) {
  const idx = STATUS_STEPS.findIndex(s => s.status === status);
  return idx === -1 ? 0 : idx;
}

// ─── Timeline interna do pedido (eventos do Firestore) ───────────────────────

// ─── Component ────────────────────────────────────────────────────────────────

export default function OrderDetailPage() {
  const { orderId } = useParams<{ orderId: string }>();
  // Convidado ("comprar sem cadastro") também vê o próprio pedido.
  const { buyer: user, isGuest, loading, logout } = useAuth();
  // Pedido ainda não liberado para esta conta (o convidado acabou de entrar
  // e a passagem dos pedidos está terminando): tenta de novo algumas vezes.
  const [listenTry, setListenTry] = useState(0);
  const router = useRouter();
  const [order, setOrder] = useState<Order | null>(null);
  useUberSync(
    order?.id,
    order?.delivery?.carrier === 'uber_direct' && !!order.delivery.uberDirectDeliveryId && order.status === 'shipped',
    user,
  );
  // "Meus pedidos" volta na mesma rolagem quando a pessoa sai daqui para lá.
  useEffect(() => {
    markOrderDetail(true);
    return () => markOrderDetail(false);
  }, []);
  const [pixTimeUp, setPixTimeUp] = useState(false);
  const now = useNow();
  // Tempo do PIX acabou com a página aberta: pede para o servidor conferir na
  // AbacatePay. Se não foi pago, o pedido expira e o estoque volta na hora
  // (antes ficava reservado até a limpeza de 48h).
  const askedExpiry = useRef(false);
  const prevStatus = useRef<string | null>(null);
  const [justPaid, setJustPaid] = useState(false);
  // Modo Natal: o pagamento confirmado ganha uma linha de boas festas.
  const christmas = useChristmas();
  const [storeWa, setStoreWa] = useState<string | null>(null);
  const [googleReview, setGoogleReview] = useState('');
  const [store, setStore] = useState<{
    address: string;
    city: string;
    hours: Array<{ label: string; text: string }>;
  } | null>(null);
  useEffect(() => {
    fetchPublicSettings()
      .then(d => {
        const url = storeWhatsapp(d);
        setStoreWa(url);
        if (typeof d.googleReviewUrl === 'string') setGoogleReview(d.googleReviewUrl);
        const street = [d.storeAddress, d.storeNumber].filter(Boolean).join(', ');
        const city = [d.storeNeighborhood, [d.storeCity, d.storeState].filter(Boolean).join(' · ')]
          .filter(Boolean)
          .join(', ');
        setStore({
          address: street,
          city: [city, d.storeCep ? `CEP ${maskCep(d.storeCep)}` : ''].filter(Boolean).join(' · '),
          hours: d.businessHours ? groupConsecutiveDays(parseBusinessHours(d.businessHours)) : [],
        });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!order || order.payment.method !== 'pix' || order.status !== 'pending_payment') return;
    const raw = order.payment.expiresAt as { toDate?: () => Date } | string | undefined;
    const d = typeof raw === 'string' ? new Date(raw) : raw?.toDate?.();
    if (!d || Number.isNaN(d.getTime())) return;
    // Já vencido ao abrir: marca na próxima volta (dispara a conferência abaixo).
    const ms = Math.max(0, d.getTime() - Date.now());
    const id = setTimeout(() => setPixTimeUp(true), ms + 500);
    return () => clearTimeout(id);
  }, [order]);

  useEffect(() => {
    if (!pixTimeUp || !order || order.status !== 'pending_payment' || askedExpiry.current || !user) return;
    askedExpiry.current = true;
    callApi(`/api/orders/${order.id}/check-payment`, { method: 'POST' }).catch(() => {});
  }, [pixTimeUp, order, user]);

  const [confirmingReceived, setConfirmingReceived] = useState(false);
  const [confirmReceivedError, setConfirmReceivedError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [newPix, setNewPix] = useState<NewPix | null>(null);
  const [pixLoading, setPixLoading] = useState(false);
  const [pixError, setPixError] = useState('');

  // Link de acesso de quem comprou sem cadastro (?acesso=, lib/guestAccess.ts):
  // entra como o convidado neste aparelho e tira o código da barra.
  const [opening, setOpening] = useState(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('acesso'),
  );
  const [accessError, setAccessError] = useState<string | null>(null);
  // Convidado do link já aceito: espera a sessão dele chegar (sem piscar o
  // cartão de acesso entre o login e o pedido).
  const [openedUid, setOpenedUid] = useState<string | null>(null);
  const accessTried = useRef(false);
  // Conta de verdade aberta aqui: o link não troca de sessão sozinho.
  const accountHere = !!user && !user.isAnonymous;
  useEffect(() => {
    if (loading || accessTried.current || !opening) return;
    accessTried.current = true;
    const token = new URLSearchParams(window.location.search).get('acesso') ?? '';
    const done = () => {
      window.history.replaceState(null, '', window.location.pathname);
      setOpening(false);
    };
    if (accountHere) {
      // Só aparece se o pedido não for desta conta (senão ele abre normalmente).
      queueMicrotask(() => {
        setAccessError(
          'Este pedido foi feito sem cadastro. Saia da sua conta neste aparelho e abra o link do e-mail de novo.',
        );
        done();
      });
      return;
    }
    if (user && guestAccessUid(token) === user.uid) {
      queueMicrotask(done);
      return;
    }
    openGuestAccess(token)
      .then(() => {
        setOpenedUid(guestAccessUid(token));
        // Se a sessão não chegar (rede caiu), volta o cartão de acesso.
        setTimeout(() => setOpenedUid(null), 10_000);
      })
      .catch(err => setAccessError(userMessage(err, 'Não deu para abrir o pedido. Tente de novo.')))
      .finally(done);
  }, [loading, opening, accountHere, user]);

  useEffect(() => {
    if (!user || !orderId) return;
    // Sem as mudanças de metadados, o "não existe" que já estava no cache
    // (pedido apagado, link reaberto pela equipe), confirmado pelo servidor,
    // não gerava evento: esqueleto eterno.
    return onSnapshot(
      doc(db, 'orders', orderId),
      ESPERA_SERVIDOR,
      snap => {
        // Pedido recém-criado no servidor ainda não está no cache do aparelho:
        // só diz que não achou com a resposta do servidor (antes piscava a
        // tela de acesso ao pedido logo depois de comprar).
        if (!snap.exists()) {
          if (!aguardaServidor(true, snap)) setNotFound(true);
          return;
        }
        setNotFound(false);
        const data = { id: snap.id, ...snap.data() } as Order;
        // Pago com a página aberta: mostra a confirmação animada no lugar do PIX.
        const was = prevStatus.current;
        prevStatus.current = data.status;
        if ((was === 'pending_payment' || was === 'payment_expired') && data.status === 'paid') setJustPaid(true);
        // Voltou do pagamento com cartão já aprovado (?pago=1): mesma confirmação.
        if (was === null && data.status === 'paid' && new URLSearchParams(window.location.search).get('pago') === '1') {
          setJustPaid(true);
          window.history.replaceState(null, '', window.location.pathname);
        }
        setOrder(data);
        if (
          data.status === 'paid' ||
          data.status === 'preparing' ||
          data.status === 'shipped' ||
          data.status === 'delivered'
        ) {
          trackPurchase({
            orderId: data.id,
            totalCents: data.totalCents,
            items: data.items.map(i => ({
              sku: i.sku,
              productId: i.productId,
              productName: i.productName,
              unitPriceCents: i.unitPrice,
              quantity: i.quantity,
            })),
          });
        }
      },
      () => {
        // Sem permissão: pedido de outra conta, ou ainda passando do convidado.
        if (listenTry < 2) setTimeout(() => setListenTry(n => n + 1), 2500);
        else setNotFound(true);
      },
    );
  }, [user, orderId, listenTry]);

  async function generatePix() {
    if (!order) return;
    setPixLoading(true);
    setPixError('');
    try {
      setNewPix(await requestNewPix(order.id));
    } catch (err) {
      setPixError(userMessage(err, 'Não foi possível gerar o PIX. Tente novamente.'));
    } finally {
      setPixLoading(false);
    }
  }

  async function confirmReceived() {
    if (!order || !user) return;
    const { confirmed } = await confirmDialog({
      message: 'Já recebeu o pedido?',
      detail: 'O pedido fica marcado como entregue.',
      confirmLabel: 'Já recebi',
    });
    if (!confirmed) return;

    setConfirmingReceived(true);
    setConfirmReceivedError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/confirm-received`, { method: 'POST' });
      if (!res.ok) {
        setConfirmReceivedError(data.error ?? 'Não foi possível confirmar. Tente de novo.');
        return;
      }
      // onSnapshot já ativo na página atualiza a tela sozinho.
    } catch {
      setConfirmReceivedError('Erro de conexão. Verifique sua internet e tente novamente.');
    } finally {
      setConfirmingReceived(false);
    }
  }

  if ((opening || (!!openedUid && user?.uid !== openedUid)) && !accountHere) return <OrderPageSkeleton />;
  // Sem sessão aqui, ou o pedido não é da sessão aberta: quem tem conta entra,
  // quem comprou sem cadastro recebe o link no e-mail da compra.
  if (!loading && !user) return <GuestOrderAccess orderId={orderId} signedIn={false} error={accessError} />;
  if (notFound) return <GuestOrderAccess orderId={orderId} signedIn error={accessError} />;
  if (loading || !order) return <OrderPageSkeleton />;

  const isCancelled = order.status === 'cancelled';
  const currentStep = stepIndex(order.status);
  const carrier = order.delivery?.carrier ?? null;
  const trackCode = order.delivery?.trackingCode;
  // Pra Correios (PAC/SEDEX), rastreia direto pelo código (Link&Track).
  // Outras transportadoras usam o orderId (a API devolve o código salvo
  // no pedido e o link de rastreio da transportadora).
  const useCorreiosTracking = !!carrier && isCorreios(carrier) && !!trackCode;
  // Uber Direct: usa a trackingUrl da entrega (link em tempo real do Uber), não código
  const rastreioUrl =
    carrier === 'uber_direct'
      ? (order.delivery?.trackingUrl ?? null)
      : carrier && trackCode
        ? trackingUrl(carrier, trackCode)
        : null;
  const timeline = customerTimeline(order.timeline).reverse();

  // Quando o pedido já foi despachado, rastrear é a informação que o
  // cliente abriu a página pra ver, não devia ficar escondido depois
  // da lista de itens e do histórico. Promove pro topo nesses casos.
  // Vencimento do PIX (Timestamp do Firestore ou ISO). Quando passa, a tela
  // já oferece um novo código, sem esperar o servidor marcar como expirado.
  const pixExpiresIso = (() => {
    if (order.payment.method !== 'pix') return undefined;
    const raw = order.payment.expiresAt as { toDate?: () => Date } | string | undefined;
    const d = typeof raw === 'string' ? new Date(raw) : raw?.toDate?.();
    return d && !Number.isNaN(d.getTime()) ? d.toISOString() : undefined;
  })();
  const pixExpired = pixTimeUp || (!!pixExpiresIso && now !== null && new Date(pixExpiresIso).getTime() <= now);

  const trackingIsPriority = !!carrier && (order.status === 'shipped' || order.status === 'delivered');
  // Pedido a caminho com rastreio dos Correios/Jadlog: código, "Rastrear" e
  // "Já recebi" sobem para o bloco do topo. No celular eles ficavam no fim
  // da página, depois de itens, histórico e ajuda.
  const trackingOnTop = trackingIsPriority && carrier !== 'pickup' && carrier !== 'manual' && carrier !== 'uber_direct';

  const trackingSection = (
    <>
      {/* Rastreio, Correios/Jadlog via TrackingTimeline, Uber Direct via link em tempo real */}
      {carrier && carrier !== 'pickup' && carrier !== 'manual' && carrier !== 'uber_direct' && (
        <section>
          <h2 className="mb-3 font-sans text-xs font-bold tracking-[0.15em] text-faint uppercase">Rastreamento</h2>
          <div className="border border-mist rounded-2xl p-5">
            {trackingOnTop && (trackCode || order.status === 'shipped') && (
              <div className="border-mist mb-4 flex flex-col gap-3 border-b pb-4">
                {trackCode && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div className="min-w-0">
                      <p className="text-xs text-faint">{carrierName(carrier)} · código de rastreio</p>
                      <p className="font-mono text-sm font-bold text-ink">{trackCode}</p>
                    </div>
                    <div className="ml-auto flex items-center gap-2">
                      <CopyCode code={trackCode} />
                      {rastreioUrl && (
                        <a
                          href={rastreioUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="border inline-flex h-11 items-center gap-1.5 rounded-full border-mist-d px-4 text-[12.5px] font-medium text-ink transition-[border-color,background-color,transform] duration-150 hover:border-ink hover:bg-warm/60 active:scale-[0.97] sm:h-9 sm:px-3.5"
                        >
                          Rastrear
                          <span className="sr-only">(abre em outra aba)</span>
                        </a>
                      )}
                    </div>
                  </div>
                )}
                {order.status === 'shipped' && (
                  <div>
                    <button
                      onClick={confirmReceived}
                      disabled={confirmingReceived}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-ink px-6 text-[13px] font-bold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.98] disabled:opacity-60 sm:w-auto"
                    >
                      <BusyLabel busy={confirmingReceived} idle="Já recebi meu pedido" busyText="Confirmando…" />
                    </button>
                    <p className="mt-2 text-[11px] leading-relaxed text-faint">
                      Confirme aqui se o pedido já chegou, mesmo antes da transportadora atualizar o status sozinha.
                    </p>
                    {confirmReceivedError && (
                      <p role="alert" className="mt-2 text-[12px] text-red-600">
                        {confirmReceivedError}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
            {/* Antes do envio não há o que rastrear: buscava e mostrava
                "Envio ainda sem código" com "Tentar novamente", como erro. */}
            {trackCode || order.status === 'shipped' || order.status === 'delivered' ? (
              <TrackingTimeline
                trackingCode={useCorreiosTracking ? trackCode : undefined}
                orderId={useCorreiosTracking ? undefined : orderId}
                carrierName={carrierName(carrier)}
              />
            ) : (
              <p className="text-[13px] leading-relaxed text-mid">
                {order.status === 'cancelled' || order.status === 'payment_expired'
                  ? 'Este pedido não foi enviado.'
                  : 'Assim que o pedido sair, você recebe o código de rastreio por e-mail e acompanha tudo por aqui.'}
              </p>
            )}
          </div>
        </section>
      )}

      {/* Uber Direct, bloco em tempo real com entregador e link de rastreio.
          Só depois que a loja despachou e a corrida existe: antes disso
          (PIX pendente, pago, separando) não há entregador para procurar. */}
      {carrier === 'uber_direct' && order.status === 'shipped' && !!order.delivery?.uberDirectDeliveryId && (
        <section>
          <h2 className="mb-3 font-sans text-xs font-bold tracking-[0.15em] text-faint uppercase">
            Acompanhe a entrega
          </h2>
          <UberTracking
            delivery={order.delivery}
            audience="cliente"
            addressLabel={(() => {
              const a = toAddress(order.address);
              return a ? streetLine(a) || undefined : undefined;
            })()}
          />
        </section>
      )}

      {/* Foto da entrega Uber (a Uber pede que a loja mostre ao cliente). */}
      {carrier === 'uber_direct' && order.status === 'delivered' && !!order.delivery?.proof?.picture && (
        <section>
          <h2 className="mb-3 font-sans text-xs font-bold tracking-[0.15em] text-faint uppercase">Foto da entrega</h2>
          <UberDeliveryProof orderId={order.id} delivery={order.delivery} audience="cliente" user={user} />
        </section>
      )}
    </>
  );

  return (
    <div>
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop py-6 sm:py-8">
          <BackLink href="/conta/pedidos">Meus pedidos</BackLink>
          <div className="flex flex-wrap items-center gap-3 pb-1">
            <h1 className="font-display tabular-nums text-[1.9rem] leading-[1.05] font-normal tracking-[-0.015em] text-ink sm:text-4xl">
              Pedido #{order.id.slice(-8).toUpperCase()}
            </h1>
            {isCancelled && (
              <span className="border rounded-full border-red-200 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-600">
                Cancelado
              </span>
            )}
          </div>
          <p className="mt-2 flex flex-wrap gap-x-2 gap-y-1 text-[13px] text-mid">
            {order.createdAt && <span>Feito em {formatTsDateTime(order.createdAt)}</span>}
            <span className="text-mist-d" aria-hidden="true">
              ·
            </span>
            <span>
              {order.items.reduce((n, it) => n + it.quantity, 0)}{' '}
              {order.items.reduce((n, it) => n + it.quantity, 0) === 1 ? 'item' : 'itens'}
            </span>
            <span className="text-mist-d" aria-hidden="true">
              ·
            </span>
            <span className="tabular-nums font-medium text-ink">{formatCurrency(order.totalCents)}</span>
          </p>
        </div>
      </div>

      <div className="container-shop py-6 sm:py-8 [&>*]:max-w-4xl">
        {/* ── Cancelado: motivo e reembolso (antes só um selo vermelho) ── */}
        {isCancelled &&
          (() => {
            const reason = customerCancelReason(order.timeline);
            const wasPaid = !!order.payment.paidAt;
            return (
              <div className="border mb-8 rounded-3xl border-red-200 bg-red-50/60 p-5 sm:p-6 dark:border-red-500/30 dark:bg-red-500/10">
                <p className="font-display text-[1.3rem] leading-tight text-ink">Este pedido foi cancelado</p>
                {reason && <p className="mt-1.5 text-[13.5px] leading-relaxed text-mid">{reason}</p>}
                <p className="mt-3 text-[13.5px] leading-relaxed text-ink">
                  {!wasPaid
                    ? 'Nenhuma cobrança foi feita.'
                    : // Antes dizia "será feito" mesmo com o dinheiro já devolvido.
                      order.payment.refundStatus === 'done'
                      ? `Devolvemos ${formatCurrency(order.totalCents)}${order.payment.refundedAt ? ` em ${formatTs(order.payment.refundedAt)}` : ''}, pelo mesmo meio de pagamento.${order.payment.method === 'card' ? ' No cartão, o valor pode aparecer só na próxima fatura.' : ''}`
                      : order.payment.refundStatus === 'processing'
                        ? `Estamos devolvendo ${formatCurrency(order.totalCents)} pelo mesmo meio de pagamento.`
                        : `O reembolso de ${formatCurrency(order.totalCents)} será feito pelo mesmo meio de pagamento.`}
                </p>
                <Link href="/produtos" className="btn-primary mt-5">
                  Ver produtos
                </Link>
              </div>
            );
          })()}

        {/* ── Progress bar ─────────────────────────────────────────── */}
        {!isCancelled && (
          <div className="mb-10">
            {/* Steps */}
            <ol className="flex items-start" aria-label="Andamento do pedido">
              {STATUS_STEPS.map((step, i) => (
                <li
                  key={step.status}
                  aria-current={i === currentStep ? 'step' : undefined}
                  className="relative flex flex-1 flex-col items-center"
                >
                  {/* linha conectora */}
                  {i > 0 && (
                    <div
                      aria-hidden="true"
                      className={`absolute top-[18px] right-1/2 h-[2px] w-full transition-colors duration-300 ${
                        i <= currentStep ? 'bg-clay' : 'bg-mist'
                      }`}
                    />
                  )}
                  {/* círculo */}
                  <div
                    className={`relative z-10 flex h-9 w-9 items-center justify-center rounded-full border-2 text-sm transition-colors duration-300 ${
                      i < currentStep || (i === currentStep && order.status === 'delivered')
                        ? 'border-clay bg-clay text-paper'
                        : i === currentStep
                          ? 'bg-white border-clay text-clay shadow-sm dark:bg-warm'
                          : 'bg-white border-mist text-faint dark:bg-warm'
                    }`}
                  >
                    {i < currentStep || (i === currentStep && order.status === 'delivered') ? (
                      <svg
                        aria-hidden="true"
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3"
                        strokeLinecap="round"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    ) : (
                      <StepIcon status={step.status} active={i === currentStep} />
                    )}
                  </div>
                  {/* label */}
                  <span
                    className={`mt-2 px-1 text-center text-[11px] leading-tight ${
                      i <= currentStep ? 'font-medium text-ink' : 'text-faint'
                    }`}
                  >
                    {step.label}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {/* ── Rastreio em destaque, pedido já a caminho/entregue ──── */}
        {trackingIsPriority && <div className="mb-8 flex flex-col gap-6">{trackingSection}</div>}

        {/* ── PIX expirado: gerar outro sem refazer o pedido ───────── */}
        {order.payment.method === 'pix' &&
          (order.status === 'payment_expired' ||
            (order.status === 'pending_payment' && (!order.payment.pixCopyPaste || pixExpired))) && (
            <div className="border mb-8 flex flex-col items-center gap-3 rounded-2xl border-amber-200 bg-amber-50/50 p-6 text-center">
              <p className="text-sm font-semibold text-ink">
                {order.status === 'payment_expired' || pixExpired
                  ? 'O PIX deste pedido expirou'
                  : 'Pague para confirmar o pedido'}
              </p>
              <p className="text-xs text-mid">
                Total: <span className="font-bold text-ink">{formatCurrency(order.totalCents)}</span>
              </p>
              <button
                type="button"
                onClick={generatePix}
                disabled={pixLoading}
                className="btn-clay min-h-11 px-6 py-3 text-xs font-semibold tracking-wide"
              >
                <BusyLabel busy={pixLoading} idle="Gerar novo PIX" busyText="Gerando…" />
              </button>
              {pixError && (
                <p role="alert" className="text-xs text-red-600">
                  {pixError}
                </p>
              )}
            </div>
          )}

        {/* ── PIX pendente: mesmo bloco do modal (tempo, copiar, QR, passos) ── */}
        {/* ── Acabou de pagar (com a página aberta) ── */}
        {/* Convidado: convite para criar a conta e ver os pedidos de qualquer
            aparelho. Ao entrar, os pedidos deste aparelho vão para a conta. */}
        {isGuest && (
          <div className="border border-mist mb-8 flex flex-col gap-3 rounded-2xl bg-warm/50 px-5 py-4 sm:flex-row sm:items-center sm:gap-5">
            <p className="flex-1 text-[13.5px] leading-relaxed text-ink">
              <strong className="font-semibold">Acompanhe de qualquer lugar.</strong>{' '}
              <span className="text-mid">Crie sua conta com o mesmo e-mail e este pedido passa a aparecer nela.</span>
            </p>
            <div className="flex shrink-0 items-center gap-4">
              <Link href="/cadastro" onClick={() => setReturnTo(`/pedidos/${orderId}`)} className="btn-outline">
                Criar conta
              </Link>
              <button
                type="button"
                onClick={() => {
                  void logout().then(() => router.push('/'));
                }}
                className="inline-flex min-h-11 items-center text-[12.5px] text-mid underline decoration-mist-d underline-offset-4 hover:text-ink"
              >
                Não é você? Sair
              </button>
            </div>
          </div>
        )}

        {justPaid && (
          <GoogleReviewsOptIn
            orderId={order.id}
            email={order.customerEmail || user?.email}
            estimatedDays={order.delivery?.estimatedDays}
          />
        )}
        {justPaid && (
          <div
            role="status"
            className="border mb-8 flex animate-fade-in flex-col items-center gap-5 rounded-3xl border-emerald-200 bg-emerald-50/60 px-6 py-7 text-center sm:flex-row sm:text-left dark:border-emerald-500/30 dark:bg-emerald-500/[0.07]"
          >
            <PaidCheck size={72} />
            <div>
              <p className="font-display text-[1.4rem] leading-tight text-ink">Pagamento confirmado!</p>
              {christmas && <p className="mt-1 text-sm font-medium text-ink">Feliz Natal da família Mikma!</p>}
              <p className="mt-1 max-w-[42ch] text-sm text-mid">
                {order.payment.method === 'pix' ? 'Recebemos o seu PIX.' : 'Cartão aprovado.'} Já vamos separar o pedido
                e você recebe um e-mail a cada etapa.
              </p>
            </div>
          </div>
        )}

        {order.status === 'pending_payment' &&
          order.payment.method === 'pix' &&
          order.payment.pixCopyPaste &&
          !pixExpired && (
            <div className="border border-mist bg-paper mb-8 max-w-md rounded-3xl p-5 sm:p-7">
              <div className="mb-5 flex items-baseline justify-between gap-3">
                <p className="font-display text-[1.3rem] leading-tight text-ink">Pague com PIX</p>
                <p className="font-display tabular-nums text-[1.2rem] text-ink">{formatCurrency(order.totalCents)}</p>
              </div>
              <PixPayBlock
                qrCode={order.payment.pixQrCode ?? ''}
                copyPaste={order.payment.pixCopyPaste}
                expiresAt={pixExpiresIso}
                orderId={order.id}
              />
            </div>
          )}

        <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-[1fr_300px] lg:gap-8">
          {/* ── Coluna principal ──────────────────────────────────── */}
          <div className="flex flex-col gap-6">
            {/* Itens */}
            <section>
              <h2 className="mb-3 font-sans text-xs font-bold tracking-[0.15em] text-faint uppercase">Itens</h2>
              <div className="border border-mist flex flex-col divide-y divide-mist overflow-hidden rounded-2xl">
                {order.items.map(item => (
                  <div
                    key={item.note ? `${item.sku}::${item.note}` : item.sku}
                    className="flex items-center gap-4 px-5 py-4"
                  >
                    <span className="relative h-[60px] w-12 shrink-0 overflow-hidden rounded-lg bg-warm">
                      {item.image && <Thumb src={item.image} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-ink">{item.productName}</p>
                      <p className="mt-0.5 text-xs text-faint">
                        {[
                          variantLabel({
                            size: item.variant.size,
                            color: item.variant.color,
                            colorName: item.variant.colorName,
                          }),
                          `${item.quantity}x`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      <SwapNote note={item.note} image={(item as { swapImage?: string }).swapImage} />
                    </div>
                    <span className="shrink-0 text-sm font-semibold text-ink">
                      {formatCurrency(item.unitPrice * item.quantity)}
                    </span>
                  </div>
                ))}
                {/* Conta fechada como no checkout: antes os itens somavam
                    R$ 379,80 e o total dizia R$ 404,80, sem o frete. */}
                {(() => {
                  const { products, shipping, pix, coupon, cardFee } = orderBreakdown(order as OrderBreakdownInput);
                  return (
                    <div className="flex flex-col gap-2 px-5 py-3.5 text-sm">
                      <div className="flex justify-between text-mid">
                        <span>Subtotal</span>
                        <span className="tabular-nums">{formatCurrency(products)}</span>
                      </div>
                      <div className="flex justify-between text-mid">
                        <span>Frete</span>
                        <span
                          className={`tabular-nums ${shipping === 0 ? 'text-emerald-700 dark:text-emerald-400' : ''}`}
                        >
                          {shipping === 0 ? 'Grátis' : formatCurrency(shipping)}
                        </span>
                      </div>
                      {pix > 0 && (
                        <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                          <span>Desconto no PIX</span>
                          <span className="tabular-nums">− {formatCurrency(pix)}</span>
                        </div>
                      )}
                      {coupon > 0 && (
                        <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                          <span>Cupom{order.couponCode ? ` ${order.couponCode}` : ''}</span>
                          <span className="tabular-nums">− {formatCurrency(coupon)}</span>
                        </div>
                      )}
                      {cardFee > 0 && (
                        <div className="flex justify-between text-mid">
                          <span>Taxa do cartão</span>
                          <span className="tabular-nums">+ {formatCurrency(cardFee)}</span>
                        </div>
                      )}
                    </div>
                  );
                })()}
                <div className="flex justify-between px-5 py-4 font-semibold text-ink">
                  <span>Total</span>
                  <span className="font-display text-xl">{formatCurrency(order.totalCents)}</span>
                </div>
              </div>
            </section>

            {/* Timeline interna do pedido */}
            {timeline.length > 0 && (
              <section>
                <h2 className="mb-3 font-sans text-xs font-bold tracking-[0.15em] text-faint uppercase">Histórico</h2>
                <div className="border border-mist rounded-2xl p-5">
                  <div className="relative">
                    {timeline.length > 1 && <div className="absolute top-4 bottom-4 left-[15px] w-px bg-mist" />}
                    <div className="flex flex-col gap-4">
                      {timeline.map((ev, i) => {
                        const isLatest = i === 0;
                        const tone = isLatest ? (TIMELINE_TONE[ev.status] ?? TIMELINE_TONE_MUTED) : TIMELINE_TONE_MUTED;
                        return (
                          <div key={i} className="flex items-start gap-3.5">
                            <div
                              className={`relative z-10 flex shrink-0 items-center justify-center rounded-full ${tone} h-8 w-8 ${isLatest ? 'ring-4 ring-paper' : ''}`}
                            >
                              <TimelineIcon status={ev.status} />
                            </div>
                            <div className="pt-1">
                              <p
                                className={isLatest ? 'text-sm font-semibold text-ink' : 'text-sm font-medium text-mid'}
                              >
                                {ev.title}
                              </p>
                              {ev.detail && <p className="mt-0.5 text-xs text-faint">{ev.detail}</p>}
                              <p className="tabular-nums mt-1 text-xs text-faint">{formatTsDateTime(ev.at)}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Rastreio, some daqui quando é prioridade (já foi promovido lá em cima) */}
            {!trackingIsPriority && trackingSection}
          </div>

          {/* ── Sidebar ───────────────────────────────────────────── */}
          <aside aria-label="Resumo do pedido" className="flex flex-col gap-4">
            {/* Troca ou devolução pelo próprio pedido (prazo da política) */}
            {order.status === 'delivered' && user && (
              <ReturnRequestCard
                order={order}
                user={user}
                whatsappHref={
                  storeWa
                    ? `${storeWa}${storeWa.includes('?') ? '&' : '?'}text=${encodeURIComponent(`Olá! Preciso de ajuda com o pedido #${order.id.slice(-8).toUpperCase()}.`)}`
                    : null
                }
              />
            )}

            {/* Pago e ainda não entregue: desistir pelo próprio site (CDC, art. 49) */}
            {['paid', 'preparing', 'shipped'].includes(order.status) && user && (
              <DesistirCard order={order} user={user} />
            )}

            {/* Ajuda com o pedido: avaliar, trocar, falar com a loja */}
            {['paid', 'preparing', 'shipped', 'delivered'].includes(order.status) &&
              (() => {
                const shortId = order.id.slice(-8).toUpperCase();
                const waHref = storeWa
                  ? `${storeWa}${storeWa.includes('?') ? '&' : '?'}text=${encodeURIComponent(`Olá! Preciso de ajuda com o pedido #${shortId}.`)}`
                  : null;
                const row =
                  'group flex items-center justify-between rounded-xl px-3 py-3 -mx-3 text-[13.5px] text-ink hover:bg-warm transition-colors';
                const arrow = (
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
                );
                return (
                  <section className="border border-mist rounded-2xl p-5">
                    <h2 className="font-display mb-3 text-[1.15rem] leading-tight font-normal text-ink">
                      Ajuda com este pedido
                    </h2>
                    <ul className="flex flex-col gap-0.5">
                      {order.status === 'delivered' && order.items[0] && (
                        <li>
                          <Link href={`/produtos/${order.items[0].productId}#avaliacoes`} className={row}>
                            Avaliar produtos{arrow}
                          </Link>
                        </li>
                      )}
                      {order.status === 'delivered' && googleReview && (
                        <li>
                          <a href={googleReview} target="_blank" rel="noopener noreferrer" className={row}>
                            Avaliar a loja no Google{arrow}
                          </a>
                        </li>
                      )}
                      {waHref && (
                        <li>
                          <a href={waHref} target="_blank" rel="noopener noreferrer" className={row}>
                            Falar com a loja no WhatsApp{arrow}
                          </a>
                        </li>
                      )}
                      <li>
                        <Link href="/trocas-e-devolucoes" className={row}>
                          Política de trocas{arrow}
                        </Link>
                      </li>
                    </ul>
                  </section>
                );
              })()}

            {/* Entrega */}
            {carrier && carrier !== 'pickup' && (
              <section className="border border-mist rounded-2xl p-5">
                <h2 className="mb-3 font-sans text-xs font-bold tracking-[0.15em] text-faint uppercase">Entrega</h2>
                <p className="text-sm font-medium text-ink">{carrierName(carrier)}</p>
                {order.delivery?.dispatchedAt && (
                  <p className="mt-1 text-xs text-faint">Despachado em {formatTs(order.delivery.dispatchedAt)}</p>
                )}
                {trackCode && !trackingOnTop && (
                  <div className="border-mist mt-3 border-t pt-3">
                    <p className="mb-1 text-xs text-faint">Código de rastreio</p>
                    <p className="font-mono text-sm font-bold text-ink">{trackCode}</p>
                    {rastreioUrl && (
                      <a
                        href={rastreioUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group mt-1 flex min-h-11 items-center gap-1.5 text-[12px] font-semibold text-clay transition-colors hover:text-clay-d"
                      >
                        Rastrear
                        <span className="sr-only">(abre em outra aba)</span>
                        <svg
                          aria-hidden="true"
                          width="11"
                          height="11"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="transition-transform duration-150 group-hover:translate-x-0.5"
                        >
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      </a>
                    )}
                  </div>
                )}
                {order.status === 'shipped' && !trackingOnTop && (
                  <div className="border-mist mt-3 border-t pt-3">
                    <button
                      onClick={confirmReceived}
                      disabled={confirmingReceived}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-ink text-[13px] font-bold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.98] disabled:opacity-60"
                    >
                      <BusyLabel busy={confirmingReceived} idle="Já recebi meu pedido" busyText="Confirmando…" />
                    </button>
                    <p className="mt-2 text-[11px] leading-relaxed text-faint">
                      Confirme aqui se o pedido já chegou, mesmo antes da transportadora atualizar o status sozinha.
                    </p>
                    {confirmReceivedError && (
                      <p role="alert" className="mt-2 text-[12px] text-red-600">
                        {confirmReceivedError}
                      </p>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Retirada: onde e quando buscar (antes mostrava o endereço do
                próprio cliente, que não serve para nada aqui). */}
            {carrier === 'pickup' && (
              <section className="border border-mist rounded-2xl p-5">
                <h2 className="mb-3 font-sans text-xs font-bold tracking-[0.15em] text-faint uppercase">
                  Onde retirar
                </h2>
                {store?.address ? (
                  <>
                    <address className="text-sm leading-relaxed text-ink not-italic">
                      {store.address}
                      <br />
                      <span className="text-mid">{store.city}</span>
                    </address>
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${store.address}, ${store.city}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex min-h-11 items-center text-xs font-medium text-clay transition-colors hover:text-clay-d"
                    >
                      Abrir no mapa
                    </a>
                  </>
                ) : (
                  <p className="text-sm text-ink">Retirada na loja</p>
                )}
                {store && store.hours.length > 0 && (
                  <dl className="border-mist mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t pt-3 text-xs">
                    {store.hours.map(h => (
                      <div key={h.label} className="contents">
                        <dt className="text-faint">{h.label}</dt>
                        <dd className="text-right text-mid">{h.text}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </section>
            )}

            {/* Endereço */}
            {carrier !== 'pickup' && (
              <section className="border border-mist rounded-2xl p-5">
                <h2 className="mb-3 font-sans text-xs font-bold tracking-[0.15em] text-faint uppercase">Endereço</h2>
                <address className="text-sm leading-relaxed text-mid not-italic">
                  {order.address.street}, {order.address.number}
                  {order.address.complement && ` · ${order.address.complement}`}
                  <br />
                  {order.address.neighborhood}, {order.address.city} · {order.address.state}
                  <br />
                  CEP {maskCep(order.address.cep)}
                </address>
              </section>
            )}

            {/* Pagamento */}
            <section className="border border-mist rounded-2xl p-5">
              <h2 className="mb-3 font-sans text-xs font-bold tracking-[0.15em] text-faint uppercase">Pagamento</h2>
              <p className="text-sm text-ink">
                {order.payment.method === 'pix'
                  ? 'PIX'
                  : `Cartão de crédito${order.payment.cardLastFour ? ` final ${order.payment.cardLastFour}` : ''}${order.payment.installments > 1 ? ` · ${order.payment.installments}x` : ' · à vista'}`}
              </p>
              {order.payment.paidAt && (
                <p className="mt-1 text-xs text-faint">Confirmado em {formatTsDateTime(order.payment.paidAt)}</p>
              )}
              {order.nfe?.status === 'autorizada' && nfeDocUrl(order.id, order.nfe, 'danfe') && (
                <a
                  href={nfeDocUrl(order.id, order.nfe, 'danfe')!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-clay transition-colors hover:text-clay-d"
                >
                  Nota fiscal nº {order.nfe.numero} (PDF)
                </a>
              )}
              {/* O XML é a nota de verdade (o PDF é só a representação): a loja
                  precisa deixar o cliente baixar (Ajuste SINIEF 07/05). */}
              {order.nfe?.status === 'autorizada' && nfeDocUrl(order.id, order.nfe, 'xml') && (
                <a
                  href={nfeDocUrl(order.id, order.nfe, 'xml')!}
                  download
                  className="mt-2 ml-4 inline-flex min-h-11 items-center text-sm font-semibold text-clay transition-colors hover:text-clay-d"
                  aria-label={`Baixar o XML da nota fiscal nº ${order.nfe.numero}`}
                >
                  XML
                </a>
              )}
            </section>
          </aside>
        </div>
      </div>

      {newPix && (
        <PIXModal
          qrCode={newPix.qrCode}
          copyPaste={newPix.copyPaste}
          orderId={order.id}
          totalCents={newPix.totalCents ?? order.totalCents}
          expiresAt={newPix.expiresAt}
          onClose={() => setNewPix(null)}
        />
      )}
    </div>
  );
}

function CopyCode({ code }: { code: string }) {
  // Clicar de novo reinicia o tempo; o aviso vai na região viva abaixo.
  const { copied, failed, message, copy } = useCopyStatus(1800);
  const state = copied ? 'copied' : failed ? 'failed' : 'idle';
  return (
    <>
      <button
        type="button"
        aria-label={`Copiar código de rastreio ${code}`}
        onClick={async () => {
          // copyText tem o plano B dos navegadores de app (Instagram,
          // WhatsApp); se nem assim der, avisa: o código está visível.
          await copy(code, 'code', { ok: 'Código copiado', fail: 'Não deu para copiar. Selecione o código e copie.' });
        }}
        className="border inline-flex h-11 items-center gap-1.5 rounded-full border-mist-d px-4 text-[12.5px] font-medium text-ink transition-[border-color,background-color,transform] duration-150 hover:border-ink hover:bg-warm/60 active:scale-[0.97] sm:h-9 sm:px-3.5"
      >
        {state === 'copied' && (
          <svg
            aria-hidden="true"
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-emerald-700"
          >
            <polyline className="check-draw" points="20 6 9 17 4 12" />
          </svg>
        )}
        <SwapText
          show={state === 'copied' ? 'Copiado' : state === 'failed' ? 'Copie à mão' : 'Copiar'}
          options={['Copiar', 'Copiado', 'Copie à mão']}
        />
      </button>
      <CopyStatus message={message} />
    </>
  );
}
