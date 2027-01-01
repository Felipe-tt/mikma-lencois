import { useEffect, useState, useRef } from 'react';

import type { CardFieldsHandle } from '@/components/checkout/CardFields';
import type { PendingCard, PendingPix } from '@/lib/orders/pendingPayment';
import { publicCardFees, type PublicCardFees } from '@/lib/payments/gatewayFees';
import { cardMinCents } from '@/lib/payments/orderPricing';
import type { SavedCard } from '@/lib/payments/savedCards.client';
import { isCheckoutPath } from '@/lib/platform/scriptOrigins';
import { fetchPublicSettings } from '@/lib/settings/publicSettings';
import type { ShippingOption } from '@/lib/shipping/types';

import type { CheckoutState } from './checkoutState';

// PIX e cartão abertos, forma de pagamento, cartões salvos, frete e regras do desconto.
export function usePaymentState({ apiError, setPausedNotice, setUnitLimit }: CheckoutState) {
  useEffect(() => {
    void fetchPublicSettings().then(d => {
      setPausedNotice(typeof d.salesPausedNotice === 'string' ? d.salesPausedNotice : null);
      setUnitLimit(Math.max(0, Number(d.maxReservedUnits) || 0));
    });
  }, [setPausedNotice, setUnitLimit]);
  const [pixData, setPixData] = useState<{
    txId: string;
    qrCode: string;
    copyPaste: string;
    orderId: string;
    expiresAt?: string;
    totalCents?: number;
  } | null>(null);
  // Com o PIX na tela, o carrinho esvazia quando o pagamento confirma.
  // Sem essa trava o listener abaixo mandava pro /carrinho e o cliente
  // nunca via o "Pagamento recebido".
  const pixShownRef = useRef(false);
  // PIX gerado há pouco e ainda não pago (ex: a pessoa recarregou a página
  // ou voltou depois): mostra um aviso pra pagar esse em vez de gerar outro.
  const [openPix, setOpenPix] = useState<PendingPix | null>(null);
  // Idem para o cartão: quem volta da página de pagamento pelo navegador
  // encontra o pedido aberto, com o link para retomar ou cancelar.
  const [openCard, setOpenCard] = useState<PendingCard | null>(null);
  const [cardCancelling, setCardCancelling] = useState(false);
  const [cardCancelErr, setCardCancelErr] = useState('');
  // Volta pelo navegador (página do cache): busca os pendentes de novo.
  const [pendingTick, setPendingTick] = useState(0);
  const apiErrorRef = useRef<HTMLDivElement>(null);
  // O erro aparece no topo do formulário e o botão de pagar fica no fim:
  // no celular parecia que nada tinha acontecido.
  useEffect(() => {
    if (apiError) apiErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [apiError]);
  const [payMethod, setPayMethod] = useState<'pix' | 'credit'>('pix');
  const [installments, setInstall] = useState(1);
  // Cartão no próprio site: chave pública (pk_) do abacatepay.js. Sem ela,
  // ou se o formulário não carregar, o cartão vai para a página da AbacatePay.
  const [cardKey, setCardKey] = useState<string | null>(null);
  const [cardCanPay, setCardCanPay] = useState(false);
  const cardRef = useRef<CardFieldsHandle>(null);
  // Chegou por navegação do React (login, link de outra página): o
  // documento continua com a política de segurança (CSP) da página de onde
  // veio, que não deixa o formulário do cartão carregar. Abre o checkout
  // como página inteira, uma vez, antes de qualquer dado ser digitado.
  useEffect(() => {
    const first = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (first && !isCheckoutPath(new URL(first.name).pathname)) window.location.replace(window.location.href);
  }, []);
  useEffect(() => {
    fetch('/api/payment/card-config')
      .then(r => r.json())
      .then(d => setCardKey(typeof d.publicKey === 'string' ? d.publicKey : null))
      .catch(() => {});
  }, []);
  // Cartões salvos da conta (convidado não tem). `cardChoice` é o id do
  // cartão salvo escolhido ou 'new' (digitar outro); `saveCard` é a caixa
  // "Salvar este cartão", desmarcada por padrão.
  const [savedCards, setSavedCards] = useState<SavedCard[]>([]);
  const [cardChoice, setCardChoice] = useState<string>('new');
  // A pessoa já escolheu (ou já tem o formulário do cartão aberto).
  const cardTouchedRef = useRef(false);
  const [saveCard, setSaveCard] = useState(false);

  const [shippingOptions, setShipOpts] = useState<ShippingOption[]>([]);
  const [selectedShipping, setSelShip] = useState<ShippingOption | null>(null);
  const [shippingLoading, setShipLoad] = useState(false);
  const [shippingError, setShipErr] = useState('');
  const [quotedCep, setQuotedCep] = useState('');

  // Configurações de desconto PIX vindas do servidor (painel → settings)
  const [pixThresholdCents, setPixThreshold] = useState(180000);
  const [cardMin, setCardMin] = useState(cardMinCents());
  const [pixDiscountPct, setPixDiscountPct] = useState(10);
  // Regra do desconto já veio do servidor (o "falta pouco" não aparece com o valor padrão).
  const [pixRuleLoaded, setPixRuleLoaded] = useState(false);
  const [cardFees, setCardFees] = useState<PublicCardFees>(() => publicCardFees(undefined));

  // CEP da última cotação pedida: a resposta de um CEP anterior que chega
  // depois (trocou o CEP com a cotação em andamento) não vale mais.
  return {
    pixData,
    setPixData,
    pixShownRef,
    openPix,
    setOpenPix,
    openCard,
    setOpenCard,
    cardCancelling,
    setCardCancelling,
    cardCancelErr,
    setCardCancelErr,
    pendingTick,
    setPendingTick,
    apiErrorRef,
    payMethod,
    setPayMethod,
    installments,
    setInstall,
    cardKey,
    setCardKey,
    cardCanPay,
    setCardCanPay,
    cardRef,
    savedCards,
    setSavedCards,
    cardChoice,
    setCardChoice,
    cardTouchedRef,
    saveCard,
    setSaveCard,
    shippingOptions,
    setShipOpts,
    selectedShipping,
    setSelShip,
    shippingLoading,
    setShipLoad,
    shippingError,
    setShipErr,
    quotedCep,
    setQuotedCep,
    pixThresholdCents,
    setPixThreshold,
    cardMin,
    setCardMin,
    pixDiscountPct,
    setPixDiscountPct,
    pixRuleLoaded,
    setPixRuleLoaded,
    cardFees,
    setCardFees,
  };
}

export type PaymentState = ReturnType<typeof usePaymentState>;
