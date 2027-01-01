import { doc, onSnapshot } from 'firebase/firestore';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import type { PriceChange } from '@/lib/cart/cartPrices';
import { db } from '@/lib/firebase/db';
import { emptyGate, WAIT_FOR_SERVER } from '@/lib/firebase/snapshot.server';
import { publicCardFees, type PublicCardFees } from '@/lib/payments/gatewayFees';
import { cardMinCents } from '@/lib/payments/orderPricing';
import { fetchPublicSettings } from '@/lib/settings/publicSettings';
import type { Cart, CartItem, Product } from '@/types';

import { cartItemKey } from './cartHelpers';

// Carrinho, estoque, cupom, remoção e regras de pagamento da página do carrinho.
export function useCartState() {
  // 0 = loja sem frete grátis. Antes começava em R$ 250 e só trocava se a
  // config fosse > 0: com frete grátis desligado o carrinho prometia
  // "Grátis" e o servidor cobrava o frete.
  const [threshold, setThreshold] = useState(0);
  const [cartError, setCartError] = useState(false);
  // Abre a leitura do carrinho de novo (Tentar de novo, ou a conexão voltou).
  const [listenTry, setListenTry] = useState(0);
  const { buyer: user, loading } = useAuth();
  const router = useRouter();
  const [cartState, setCart] = useState<Cart | null>(null);
  const [cartLoadingState, setCartLoading] = useState(true);
  // Visitante não tem carrinho salvo: vazio e já carregado.
  const cart = user ? cartState : null;
  const cartLoading = !!user && cartLoadingState;
  const [stockMap, setStockMap] = useState<Record<string, number>>({}); // por sku: o disponível
  const [activeMap, setActiveMap] = useState<Record<string, boolean>>({}); // por productId: se está ativo
  // Produto de cada linha (para a troca de fronha do jogo de cama).
  const [productMap, setProductMap] = useState<Record<string, Product>>({});
  // Fronhas avulsas do catálogo e o estoque delas, só com jogo de cama no carrinho.
  const [pillowcases, setPillowcases] = useState<Product[]>([]);
  const [pillowcaseStock, setPillowcaseStock] = useState<Record<string, number>>({});
  const [swapping, setSwapping] = useState<string | null>(null);
  // Preço que mudou desde que o item entrou no carrinho (o carrinho já foi atualizado).
  const [priceChanges, setPriceChanges] = useState<PriceChange[]>([]);
  const [couponCode, setCouponCode] = useState('');
  const [couponOpen, setCouponOpen] = useState(false);
  const [couponApplied, setCouponApplied] = useState<{ code: string; discount: number } | null>(null);
  const [couponError, setCouponError] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  // Quantidade do toque no + e −, mostrada antes de o servidor gravar: o
  // número, o total da linha e o resumo mudam no toque. Antes esperavam a
  // ida e volta da gravação (meio segundo no 4G) e parecia que o toque não
  // tinha pegado, então a pessoa tocava de novo. Sai quando o carrinho
  // gravado chega com essa quantidade, ou se a gravação não acontece.
  const [qtyOverride, setQtyOverride] = useState<Record<string, number>>({});
  const [itemError, setItemError] = useState('');
  // Estoque carregado ao menos uma vez: até lá fica o esqueleto. Antes o
  // aviso "Só restam N" aparecia depois e empurrava preço e quantidade.
  const [stockReady, setStockReady] = useState(false);
  // Item removido, com a posição, pra desfazer por alguns segundos.
  const [lastRemoved, setLastRemoved] = useState<{ item: CartItem; index: number } | null>(null);
  // Linha que recebe o foco depois de remover (o botão some junto com o item).
  const focusAfterRemoveRef = useRef<number | null>(null);
  // Vendas pausadas no painel: o carrinho continua editável, só não finaliza.
  const [pausedNotice, setPausedNotice] = useState<string | null>(null);
  // Teto de peças por cliente em pedidos não pagos (0 = ainda não carregou).
  const [unitLimit, setUnitLimit] = useState(0);
  const [pixRule, setPixRule] = useState<{ thresholdCents: number; pct: number } | null>(null);
  const [cardFees, setCardFees] = useState<PublicCardFees>(() => publicCardFees(undefined));
  // Mínimo para pagar no cartão (painel): abaixo dele o checkout só aceita PIX.
  const [cardMin, setCardMin] = useState(cardMinCents());
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Frete da entrega mais barata para o CEP (CartShipping); null = sem CEP ainda.
  const [shipCents, setShipCents] = useState<number | null>(null);
  // "Finalizar compra" tocado: a página do checkout está abrindo.
  const [goingToCheckout, setGoingToCheckout] = useState(false);
  // Voltou pelo navegador (página do cache): o botão volta ao normal.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) setGoingToCheckout(false);
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  useEffect(() => {
    void fetchPublicSettings().then(d => {
      setThreshold(Math.max(0, Number(d.freeShippingThresholdCents) || 0));
      setPausedNotice(typeof d.salesPausedNotice === 'string' ? d.salesPausedNotice : null);
      setUnitLimit(Math.max(0, Number(d.maxReservedUnits) || 0));
    });
    fetch('/api/checkout/pix-discount')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d) {
          setPixRule({ thresholdCents: Number(d.pixDiscountThresholdCents) || 0, pct: Number(d.pixDiscountPct) || 0 });
        }
        if (d?.cardFees) setCardFees(publicCardFees(d.cardFees));
        if (typeof d?.cardMinCents === 'number') setCardMin(d.cardMinCents);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (loading) return;
    // replace: com push, voltar do login caía no carrinho, que mandava
    // pro login de novo, e o botão Voltar ficava preso.
    // Visitante ainda não tem carrinho (adicionar já pede login ou
    // "continuar sem cadastro"): mostra o carrinho vazio em vez de jogar
    // direto no login, que não oferecia comprar sem cadastro.
    if (!user) return;
    // Sem sinal e sem cópia no aparelho, o vazio não é resposta: a tela dizia
    // "carrinho vazio" a quem tinha peças guardadas na conta.
    const gate = emptyGate(() => {
      setCartError(true);
      setCartLoading(false);
    });
    const unsub = onSnapshot(
      doc(db, 'carts', user.uid),
      WAIT_FOR_SERVER,
      snap => {
        if (gate.holds(!snap.exists(), snap)) return;
        const next = snap.exists() ? (snap.data() as Cart) : null;
        setCart(next);
        setQtyOverride(o => {
          const keys = Object.keys(o);
          if (!keys.length) return o;
          const saved = new Map((next?.items ?? []).map(i => [cartItemKey(i), i.quantity]));
          const kept = Object.fromEntries(keys.filter(k => saved.has(k) && saved.get(k) !== o[k]).map(k => [k, o[k]]));
          return Object.keys(kept).length === keys.length ? o : kept;
        });
        setCartError(false);
        setCartLoading(false);
      },
      () => {
        // Sem isso o esqueleto ficava pra sempre se a leitura falhasse.
        setCartError(true);
        setCartLoading(false);
      },
    );
    return () => {
      gate.stop();
      unsub();
    };
  }, [user, loading, router, listenTry]);

  // Leitura falhou: quando a internet volta, tenta de novo sozinha.
  useEffect(() => {
    if (!cartError) return;
    const again = () => setListenTry(t => t + 1);
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [cartError]);

  // Busca estoque disponível para todos os SKUs do carrinho
  return {
    threshold,
    setThreshold,
    cartError,
    setCartError,
    setListenTry,
    user,
    loading,
    router,
    cartState,
    setCart,
    cartLoadingState,
    setCartLoading,
    cart,
    cartLoading,
    stockMap,
    setStockMap,
    activeMap,
    setActiveMap,
    productMap,
    setProductMap,
    fronhas: pillowcases,
    setFronhas: setPillowcases,
    fronhaStock: pillowcaseStock,
    setFronhaStock: setPillowcaseStock,
    swapping,
    setSwapping,
    priceChanges,
    setPriceChanges,
    couponCode,
    setCouponCode,
    couponOpen,
    setCouponOpen,
    couponApplied,
    setCouponApplied,
    couponError,
    setCouponError,
    couponLoading,
    setCouponLoading,
    removing,
    setRemoving,
    qtyOverride,
    setQtyOverride,
    itemError,
    setItemError,
    stockReady,
    setStockReady,
    lastRemoved,
    setLastRemoved,
    focusAfterRemoveRef,
    pausedNotice,
    setPausedNotice,
    unitLimit,
    setUnitLimit,
    pixRule,
    setPixRule,
    cardFees,
    setCardFees,
    cardMin,
    setCardMin,
    headingRef,
    shipCents,
    setShipCents,
    goingToCheckout,
    setGoingToCheckout,
  };
}

export type CartState = ReturnType<typeof useCartState>;
