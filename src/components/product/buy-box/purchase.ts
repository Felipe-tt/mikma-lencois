import { useEffect } from 'react';

import { startNavigation } from '@/components/ui/NavigationProgress';
import { addCartLine } from '@/lib/cart/addCartLine';
import { saveBuyNowChoice } from '@/lib/cart/buyNowChoice';
import { readPendingPurchase, clearPendingPurchase } from '@/lib/cart/pendingPurchase';
import { interestFreeHint } from '@/lib/payments/orderPricing';
import { readSession, writeSession } from '@/lib/platform/safeStorage';
import type { ProductVariant } from '@/types';

import type { BuyState } from './buyState';
import { freshStock, shortStock } from './freshStock';
import type { GuestPurchase } from './guestPurchase';

/** Última linha posta por "Comprar agora" nesta aba. */
const BUY_NOW_KEY = 'mikma_buy_now';
const OFFLINE_ADD = 'Sem internet no momento. Toque de novo quando a conexão voltar.';

// Preço, parcelas e PIX; adicionar ao carrinho, comprar agora e retomar a compra do visitante.
export function usePurchase({
  product,
  pixDiscountThresholdCents,
  pixDiscountPct,
  cardFees,
  note,
  swapSku,
  swapImage,
  swapQtyPerUnit,
  maxQty,
  user,
  loading,
  setSelectedVariantId,
  setAddedQty,
  setAddedCount,
  setQty,
  setAdding,
  setBuyingNow,
  setAddedOpen,
  setCartError,
  cartCount,
  selectedVariant,
  getStock,
  availableStock,
  qty,
  replayedRef,
  guestIntentRef,
  askLogin,
}: BuyState & GuestPurchase) {
  // ── Preço, parcelamento e PIX, mesma lógica do checkout, uma única fonte de verdade visual ──
  const lineTotal = product.price * qty;
  // Só anuncia "sem juros" até a última parcela que é de fato sem juros
  // (lib/payments/orderPricing: até 3x o mesmo total; de 4x, a taxa da parcela).
  // Com a taxa da operadora repassada, o total no cartão passa do preço:
  // aparece junto do "sem juros", para o anúncio não esconder a diferença
  // (CDC art. 31 e Lei 10.962/2004, art. 5º-A).
  const { n: maxInstall, perCents: installVal, totalCents: cardTotal } = interestFreeHint(lineTotal, cardFees);
  const pixEligible = pixDiscountThresholdCents > 0 && lineTotal >= pixDiscountThresholdCents;
  const pixDiscount = pixEligible ? Math.round(lineTotal * (pixDiscountPct / 100)) : 0;
  const pixTotal = lineTotal - pixDiscount;
  // Aviso do desconto no PIX (na linha da quantidade): só nos produtos em
  // que dá para chegar lá com o estoque, e só a partir da metade do valor.
  const pixReachable =
    pixDiscountThresholdCents > 0 && product.price * availableStock >= pixDiscountThresholdCents * 0.5;
  const pixNear = pixReachable && lineTotal >= pixDiscountThresholdCents * 0.5;
  const pixMissing = Math.max(0, pixDiscountThresholdCents - lineTotal);

  /** Devolve quantas unidades entraram de fato (0 se já estava no limite do estoque). */
  async function addItemToCart(
    variant: ProductVariant,
    finalQty: number,
    upTo = false,
    left = Infinity,
  ): Promise<number> {
    if (!user) return 0;
    return addCartLine({
      uid: user.uid,
      product,
      variant,
      qty: finalQty,
      stock: Math.min(getStock(variant), maxQty ?? Infinity, left),
      note,
      swap: { swapSku, swapQtyPerUnit, swapImage },
      upTo,
    });
  }

  async function addToCart(variant = selectedVariant, amount = qty) {
    if (loading) return;
    // Sem internet: diz na hora, em vez de girar até a gravação desistir
    // (ou, para o visitante, abrir o login que não carrega).
    if (!navigator.onLine) {
      setCartError(OFFLINE_ADD);
      return;
    }
    if (!user) {
      askLogin('cart');
      return;
    }
    if (!variant || getStock(variant) === 0) return;
    setAdding(true);
    setCartError(null);
    try {
      const before = cartCount;
      const n = await addItemToCart(variant, amount);
      if (n === 0) {
        // Antes mostrava "Adicionado" mesmo sem adicionar nada.
        setCartError('Você já tem no carrinho todo o estoque disponível deste item.');
      } else {
        setAddedQty(n);
        setAddedCount({ before, after: before + n });
        setAddedOpen(true);
      }
    } catch (err) {
      console.error('addToCart error:', err);
      setCartError('Não foi possível adicionar ao carrinho. Verifique sua conexão e tente de novo.');
    } finally {
      setAdding(false);
    }
  }

  async function buyNow(variant = selectedVariant, amount = qty) {
    if (loading) return;
    if (!navigator.onLine) {
      setCartError(OFFLINE_ADD);
      return;
    }
    if (!user) {
      askLogin('buy');
      return;
    }
    if (!variant || getStock(variant) === 0) return;
    setBuyingNow(true);
    setCartError(null);
    try {
      // Vendido enquanto a página estava aberta: avisa aqui. Antes a pessoa
      // preenchia o checkout inteiro e só descobria ao pagar.
      const left = await freshStock({ sku: `${product.id}_${variant.id}`, swapSku, swapQtyPerUnit });
      const problem = shortStock(left, amount);
      if (problem) {
        setCartError(problem);
        setBuyingNow(false);
        return;
      }
      // Voltou do checkout e tocou de novo: é a mesma compra. Somava outra
      // vez e a pessoa pagava 2 sem perceber.
      const line = `${product.id}_${variant.id}|${note ?? ''}`;
      await addItemToCart(variant, amount, readSession(BUY_NOW_KEY) === line, left);
      writeSession(BUY_NOW_KEY, line);
      saveBuyNowChoice(product.id, { variantId: variant.id, qty: amount, swapSku: swapSku ?? null });
      startNavigation('/checkout');
      // Página inteira: a política de segurança do checkout (formulário do
      // cartão) só vale quando o documento abre nele.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/checkout');
    } catch (err) {
      console.error('buyNow error:', err);
      setCartError('Não foi possível adicionar ao carrinho. Verifique sua conexão e tente de novo.');
      setBuyingNow(false);
    }
  }

  // Voltou pelo navegador (página do cache): o botão ficava em "Preparando…".
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) setBuyingNow(false);
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, [setBuyingNow]);

  // Celular: o 8º número já cota. O teclado numérico e a barra de compra
  // cobriam a resposta logo abaixo do campo, e a pessoa não via que tinha
  // calculado. Agora o teclado desce e a lista para inteira na tela.
  useEffect(() => {
    if (!user || replayedRef.current) return;
    const pending = guestIntentRef.current ?? readPendingPurchase();
    guestIntentRef.current = null;
    if (!pending || pending.productId !== product.id) return;
    const variant = product.variants.find(v => v.id === pending.variantId);
    replayedRef.current = true;
    clearPendingPurchase();
    if (!variant) return;
    setSelectedVariantId(variant.id);
    setQty(pending.qty);
    if (pending.action === 'cart') addToCart(variant, pending.qty);
    else buyNow(variant, pending.qty);
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    lineTotal,
    maxInstall,
    installVal,
    cardTotal,
    pixEligible,
    pixDiscount,
    pixTotal,
    pixReachable,
    pixNear,
    pixMissing,
    addItemToCart,
    addToCart,
    buyNow,
  };
}

export type Purchase = ReturnType<typeof usePurchase>;
