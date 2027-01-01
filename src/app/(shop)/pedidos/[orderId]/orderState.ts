import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { useChristmas } from '@/components/providers/ChristmasContext';
import { groupConsecutiveDays, parseBusinessHours } from '@/lib/content/businessHours';
import { storeWhatsapp } from '@/lib/content/whatsapp';
import { useNow } from '@/lib/hooks/useClientOnly';
import { useUberSync } from '@/lib/hooks/useUberSync';
import { markOrderDetail } from '@/lib/orders/listMemory';
import type { NewPix } from '@/lib/orders/requestNewPix';
import { callApi } from '@/lib/platform/callApi';
import { fetchPublicSettings } from '@/lib/settings/publicSettings';
import { maskCep } from '@/lib/shared/masks';
import type { Order } from '@/types';

// Pedido ao vivo, PIX, Natal, contato da loja e o estado dos botões da página do pedido.
export function useCustomerOrderState() {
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
  const prevStatusRef = useRef<string | null>(null);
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

  // Cartão em análise: pergunta ao abrir e a cada minuto. Sem isso, a recusa do
  // banco não chegava aqui e a página dizia "conferindo" por dois dias.
  const cardWaiting =
    !!user && order?.status === 'pending_payment' && order.payment.method === 'card' ? order.id : null;
  useEffect(() => {
    if (!cardWaiting) return;
    const ask = () => {
      if (document.visibilityState === 'visible') {
        callApi(`/api/orders/${cardWaiting}/check-payment`, { method: 'POST' }).catch(() => {});
      }
    };
    ask();
    const id = setInterval(ask, 60_000);
    return () => clearInterval(id);
  }, [cardWaiting]);

  const [confirmingReceived, setConfirmingReceived] = useState(false);
  const [confirmReceivedError, setConfirmReceivedError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [newPix, setNewPix] = useState<NewPix | null>(null);
  const [pixLoading, setPixLoading] = useState(false);
  const [pixError, setPixError] = useState('');

  // Link de acesso de quem comprou sem cadastro (?acesso=, lib/auth/guestAccess.ts):
  // entra como o convidado neste aparelho e tira o código da barra.
  const [opening, setOpening] = useState(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('acesso'),
  );
  const [accessError, setAccessError] = useState<string | null>(null);
  // Convidado do link já aceito: espera a sessão dele chegar (sem piscar o
  // cartão de acesso entre o login e o pedido).
  const [openedUid, setOpenedUid] = useState<string | null>(null);
  return {
    orderId,
    user,
    isGuest,
    loading,
    logout,
    listenTry,
    setListenTry,
    router,
    order,
    setOrder,
    pixTimeUp,
    setPixTimeUp,
    now,
    askedExpiry,
    prevStatusRef,
    justPaid,
    setJustPaid,
    christmas,
    storeWa,
    setStoreWa,
    googleReview,
    setGoogleReview,
    store,
    setStore,
    confirmingReceived,
    setConfirmingReceived,
    confirmReceivedError,
    setConfirmReceivedError,
    notFound,
    setNotFound,
    newPix,
    setNewPix,
    pixLoading,
    setPixLoading,
    pixError,
    setPixError,
    opening,
    setOpening,
    accessError,
    setAccessError,
    openedUid,
    setOpenedUid,
  };
}

export type CustomerOrderState = ReturnType<typeof useCustomerOrderState>;
