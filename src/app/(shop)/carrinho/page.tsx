'use client';
import { doc, onSnapshot, runTransaction, updateDoc } from 'firebase/firestore';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { CartShipping } from '@/components/cart/CartShipping';
import { MontarJunto } from '@/components/cart/MontarJunto';
import { LikeButton } from '@/components/cart/MontarUi';
import { ReservedUnitsNotice } from '@/components/cart/ReservedUnitsNotice';
import { SugestoesVazio } from '@/components/cart/SugestoesVazio';
import { SwapNote } from '@/components/cart/SwapNote';
import { FronhaChooser, fronhaOptionsFrom } from '@/components/product/FronhaChooser';
import { useAuth } from '@/components/providers/AuthContext';
import { startNavigation } from '@/components/ui/NavigationProgress';
import { Rolling } from '@/components/ui/Rolling';
import { CartSkeleton } from '@/components/ui/Skeleton';
import { SwipeToDismiss } from '@/components/ui/SwipeToDismiss';
import { Toast } from '@/components/ui/Toast';
import { setReturnTo } from '@/lib/auth/returnTo';
import { lineAvailable } from '@/lib/cart/cartLine';
import { cartProductKey, withCurrentPrices, type PriceChange } from '@/lib/cart/cartPrices';
import { LOG_MAX } from '@/lib/cart/constants';
import { lineKey as cartLineKey, swapFieldsFrom, withSwappedLine } from '@/lib/cart/sharedCart';
import { loadCatalog } from '@/lib/catalog/catalog.client';
import { getFronhaCount, swapPairsPerUnit } from '@/lib/catalog/fronhaSwap';
import { readShopProducts } from '@/lib/catalog/shopProducts.client';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { db } from '@/lib/firebase/db';
import { getStockUrgency } from '@/lib/inventory/stockUrgency';
import { publicCardFees, type PublicCardFees } from '@/lib/payments/gatewayFees';
import { cardMinCents, computePixDiscountCents, interestFreeHint } from '@/lib/payments/orderPricing';
import { callApi } from '@/lib/platform/callApi';
import { fetchPublicSettings } from '@/lib/settings/publicSettings';
import { formatCurrency } from '@/lib/utils/format';
import type { Cart, CartItem, Product } from '@/types';

export default function CartPage() {
  // 0 = loja sem frete grátis. Antes começava em R$ 250 e só trocava se a
  // config fosse > 0: com frete grátis desligado o carrinho prometia
  // "Grátis" e o servidor cobrava o frete.
  const [threshold, setThreshold] = useState(0);
  const [cartError, setCartError] = useState(false);
  const { buyer: user, loading } = useAuth();
  const router = useRouter();
  const [cartState, setCart] = useState<Cart | null>(null);
  const [cartLoadingState, setCartLoading] = useState(true);
  // Visitante não tem carrinho salvo: vazio e já carregado.
  const cart = user ? cartState : null;
  const cartLoading = !!user && cartLoadingState;
  const [stockMap, setStockMap] = useState<Record<string, number>>({}); // sku → disponível
  const [activeMap, setActiveMap] = useState<Record<string, boolean>>({}); // productId → ativo
  // Produto de cada linha (para a troca de fronha do jogo de cama).
  const [productMap, setProductMap] = useState<Record<string, Product>>({});
  // Fronhas avulsas do catálogo e o estoque delas, só com jogo de cama no carrinho.
  const [fronhas, setFronhas] = useState<Product[]>([]);
  const [fronhaStock, setFronhaStock] = useState<Record<string, number>>({});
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
  const focusAfterRemove = useRef<number | null>(null);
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
    return onSnapshot(
      doc(db, 'carts', user.uid),
      snap => {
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
  }, [user, loading, router]);

  // Busca estoque disponível para todos os SKUs do carrinho
  useEffect(() => {
    const items: CartItem[] = cart?.items ?? [];
    if (items.length === 0) return;
    // Inclui a fronha trocada (Jogo de Cama): ela também precisa ter estoque.
    const skus = Array.from(new Set(items.flatMap(i => (i.swapSku ? [i.sku, i.swapSku] : [i.sku]))));
    // Pelo servidor: o documento de estoque não é mais público (tem o histórico).
    fetch(`/api/stock?skus=${encodeURIComponent(skus.join(','))}`)
      .then(res => (res.ok ? res.json() : {}))
      .then((map: Record<string, number>) => setStockMap(map))
      .catch(() => {})
      .finally(() => setStockReady(true));
  }, [cart]);

  // Depois que o item sai da lista, o foco vai pro botão de remover da
  // linha que ocupou o lugar dele (ou da anterior, ou o título). Sem isso
  // o foco caía no <body> e o teclado voltava pro topo da página.
  useEffect(() => {
    const i = focusAfterRemove.current;
    if (i === null) return;
    focusAfterRemove.current = null;
    const count = cart?.items?.length ?? 0;
    const target = count === 0 ? null : Math.min(i, count - 1);
    const visible =
      target === null
        ? undefined
        : Array.from(document.querySelectorAll<HTMLButtonElement>(`[data-remove-index="${target}"]`)).find(
            b => b.offsetParent !== null,
          );
    (visible ?? headingRef.current ?? document.getElementById('cart-empty-title'))?.focus();
  }, [cart]);

  // Produto pode ter sido desativado (removido do catálogo) depois de já
  // estar no carrinho de alguém — sem checar isso aqui, a pessoa só
  // descobriria no checkout (ou, sem essa validação, nem descobriria:
  // era possível comprar um produto desativado que ficou esquecido no
  // carrinho). Busca em paralelo com o estoque, por productId.
  // Lido no Firestore, não no catálogo em cache: o preço daqui é gravado no
  // carrinho e precisa ser o que o servidor cobra (placeOrder lê na hora).
  // Só relê quando entra ou sai um produto (ver cartProductKey).
  const productKey = cartProductKey(cart?.items ?? []);
  useEffect(() => {
    if (!productKey) return;
    let cancelled = false;
    // Fora do catálogo ou excluído vira "indisponível" (lib/catalog/shopProducts.client).
    readShopProducts(productKey.split(','))
      .then(reads =>
        reads.map(r => ({
          ...r,
          product: r.data ? ({ id: r.id, ...r.data } as Product) : null,
        })),
      )
      .then(results => {
        if (cancelled) return;
        setActiveMap(Object.fromEntries(results.map(r => [r.id, r.active])));
        setProductMap(Object.fromEntries(results.flatMap(r => (r.product ? [[r.id, r.product]] : []))));
        // Preço mudou desde que o item entrou: o carrinho passa a mostrar (e o
        // resumo a somar) o preço que o servidor vai cobrar.
        const prices = new Map(
          results.flatMap(r => (typeof r.price === 'number' ? [[r.id, r.price] as [string, number]] : [])),
        );
        if (!user) return;
        // Aplica sobre o carrinho de agora: a busca dos preços leva tempo, e
        // gravar a lista de antes apagava item posto nesse meio-tempo.
        changeCart(user.uid, c => {
          const now = withCurrentPrices(c.items ?? [], prices);
          if (now) setPriceChanges(now.changes);
          return now ? { items: now.items } : null;
        }).catch(() => {});
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [productKey, user]);

  // Jogo de cama no carrinho: o dono também troca a fronha aqui (antes só
  // dava na página do produto e no link do "Montar junto"). As fronhas vêm
  // do catálogo em cache (/api/products): antes era uma leitura no
  // Firestore por fronha ativa, a cada visita. Preço e "à venda" da troca o
  // servidor confere ao fechar o pedido (sanitizeSwaps).
  const hasJogo = Object.values(productMap).some(p => p.category === 'Jogos de cama');
  useEffect(() => {
    if (!hasJogo) return;
    loadCatalog()
      .then(all => setFronhas(all.filter(p => p.category === 'Fronhas')))
      .catch(() => {});
  }, [hasJogo]);
  const fronhaKey = fronhas
    .flatMap(f => (f.variants ?? []).slice(0, 1).map(v => `${f.id}_${v.id}`))
    .slice(0, 30)
    .join(',');
  useEffect(() => {
    if (!fronhaKey) return;
    fetch(`/api/stock?skus=${encodeURIComponent(fronhaKey)}`)
      .then(r => (r.ok ? r.json() : {}))
      .then(setFronhaStock)
      .catch(() => {});
  }, [fronhaKey, cart]);

  // Item esgotado ou com quantidade acima do estoque também trava o botão:
  // antes passava daqui e o erro só aparecia no último passo do checkout.
  const hasUnavailableItem = (cart?.items ?? []).some(item => {
    const avail = lineAvailable(item, stockMap, cart?.items);
    return activeMap[item.productId] === false || (avail !== undefined && avail < item.quantity);
  });

  const subtotalForCoupon = (cart?.items ?? []).reduce((a, i) => a + i.unitPrice * i.quantity, 0);

  // Cupom gravado no carrinho: o servidor usa no pagamento, então a tela
  // mostra o desconto também, e recalcula quando o subtotal muda (antes o
  // desconto ficava o da hora em que foi aplicado, mesmo tirando itens).
  useEffect(() => {
    const saved = cart?.couponCode;
    if (!user || !saved || subtotalForCoupon <= 0) return;
    let cancelled = false;
    // Espera os cliques de quantidade pararem: cada consulta conta no limite
    // de tentativas de cupom da conta.
    const timer = setTimeout(() => {
      callApi<{ discountCents: number }>('/api/checkout/validate-coupon', {
        method: 'POST',
        body: { code: saved, orderCents: subtotalForCoupon },
      })
        .then(({ res, data }) => {
          if (cancelled) return;
          if (res.ok) setCouponApplied({ code: saved, discount: data.discountCents ?? 0 });
          else if (res.status === 400 || res.status === 404) {
            // Cupom deixou de valer (expirou, esgotou): tira do carrinho e avisa.
            // Limite de tentativas ou falha do servidor não dizem nada do cupom.
            setCouponError(data.error ?? `O cupom ${saved} não é mais válido.`);
            setCouponApplied(null);
            updateDoc(doc(db, 'carts', user.uid), { couponCode: null }).catch(() => {});
          }
        })
        .catch(() => {});
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cart?.couponCode, user, subtotalForCoupon]);

  async function removeItem(sku: string, note?: string) {
    if (!user || !cart) return;
    setRemoving(note ? `${sku}::${note}` : sku);
    setItemError('');
    const index = cart.items.findIndex(i => i.sku === sku && i.note === note);
    try {
      focusAfterRemove.current = index;
      const gone = cart.items[index];
      await changeCart(user.uid, c => ({
        items: (c.items ?? []).filter(i => !(i.sku === sku && i.note === note)),
        ...shareLog(c.share, gone ? `tirou ${gone.productName}` : ''),
      }));
      if (index >= 0) setLastRemoved({ item: cart.items[index], index });
    } catch {
      focusAfterRemove.current = null;
      setItemError('Não foi possível remover o item. Verifique sua conexão e tente de novo.');
    } finally {
      setRemoving(null);
    }
  }
  async function undoRemove() {
    if (!user || !lastRemoved) return;
    const { item, index } = lastRemoved;
    setLastRemoved(null);
    try {
      await changeCart(user.uid, c => {
        const current = c.items ?? [];
        // Já voltou por outro caminho (outra aba): não duplica.
        if (current.some(i => i.sku === item.sku && i.note === item.note)) return null;
        const next = [...current];
        next.splice(Math.min(index, next.length), 0, item);
        return { items: next, ...shareLog(c.share, `devolveu ${item.productName}`) };
      });
    } catch {
      setItemError('Não foi possível devolver o item. Adicione de novo pela página do produto.');
    }
  }

  // + e − somam sobre o que está gravado: dois toques rápidos, antes de a
  // tela atualizar, mandavam a mesma quantidade e valiam um só.
  async function stepQty(item: CartItem, delta: 1 | -1) {
    if (!user || !cart) return;
    if (delta < 0 && item.quantity <= 1) {
      await removeItem(item.sku, item.note);
      return;
    }
    setItemError('');
    const key = cartItemKey(item);
    // `item` já vem com a quantidade da tela (com os toques ainda gravando).
    setQtyOverride(o => ({ ...o, [key]: item.quantity + delta }));
    let changed = false;
    const undo = () => setQtyOverride(o => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key)));
    try {
      await changeCart(user.uid, c => {
        changed = false;
        const items = c.items ?? [];
        const current = items.find(i => i.sku === item.sku && i.note === item.note);
        if (!current) return null;
        const qty = current.quantity + delta;
        // Um toque a mais no − não tira o item (para tirar, o toque é no 1).
        if (qty < 1 || (delta > 0 && qty > (lineAvailable(current, stockMap, items) ?? 99))) return null;
        changed = true;
        return {
          items: items.map(i => (i === current ? { ...i, quantity: qty } : i)),
          ...shareLog(c.share, `mudou a quantidade de ${current.productName}`),
        };
      });
      // Nada gravado (estoque, outra aba): volta para o que está salvo.
      if (!changed) undo();
    } catch {
      undo();
      setItemError('Não foi possível atualizar a quantidade. Verifique sua conexão e tente de novo.');
    }
  }

  async function swapFronha(item: CartItem, swapSku: string | null) {
    if (!user) return;
    const main = productMap[item.productId];
    const fronha = swapSku ? fronhas.find(f => (f.variants ?? []).some(v => `${f.id}_${v.id}` === swapSku)) : undefined;
    if (!main || (swapSku && !fronha)) return;
    const swap = swapSku && fronha ? swapFieldsFrom(main, fronha, swapSku) : null;
    const key = cartLineKey(item);
    setSwapping(key);
    setItemError('');
    try {
      await changeCart(user.uid, c => {
        const items = c.items ?? [];
        const current = items.find(i => cartLineKey(i) === key);
        if (!current) return null;
        return {
          items: withSwappedLine(items, current, swap),
          ...shareLog(
            c.share,
            swap ? `trocou a fronha de ${current.productName}` : `voltou a fronha padrão de ${current.productName}`,
          ),
        };
      });
    } catch {
      setItemError('Não foi possível trocar a fronha. Verifique sua conexão e tente de novo.');
    } finally {
      setSwapping(null);
    }
  }

  async function applyCoupon() {
    if (!couponCode.trim() || !user) return;
    setCouponLoading(true);
    setCouponError('');
    try {
      const { res, data } = await callApi<{ discountCents: number }>('/api/checkout/validate-coupon', {
        method: 'POST',
        body: { code: couponCode.trim(), orderCents: subtotal },
      });
      if (!res.ok) {
        setCouponError(data.error ?? 'Cupom inválido.');
        return;
      }
      const discountCents = data.discountCents ?? 0;
      setCouponApplied({ code: couponCode.toUpperCase().trim(), discount: discountCents });
      // Persiste no carrinho para o checkout e backend lerem
      await updateDoc(doc(db, 'carts', user.uid), { couponCode: couponCode.toUpperCase().trim() });
    } catch {
      setCouponError('Erro ao verificar cupom. Tente novamente.');
    } finally {
      setCouponLoading(false);
    }
  }

  async function removeCoupon() {
    if (!user) return;
    setCouponApplied(null);
    setCouponCode('');
    await updateDoc(doc(db, 'carts', user.uid), { couponCode: null }).catch(() =>
      setCouponError('Não foi possível remover o cupom. Verifique sua conexão e tente de novo.'),
    );
  }

  const items: CartItem[] = (cart?.items ?? []).map(i => {
    const q = qtyOverride[cartItemKey(i)];
    return q === undefined ? i : { ...i, quantity: q };
  });
  const subtotal = items.reduce((a, i) => a + i.unitPrice * i.quantity, 0);
  // Só vale o cupom que continua gravado no carrinho: quando ele deixava de
  // valer (ou saía por outra aba), o resumo seguia mostrando o desconto.
  const coupon = couponApplied && couponApplied.code === cart?.couponCode ? couponApplied : null;
  const discount = coupon?.discount ?? 0;
  const total = Math.max(0, subtotal - discount);
  // Frete grátis conta os produtos menos o cupom (mesma regra do pagamento).
  const remaining = Math.max(0, threshold - total);
  const progress = Math.min(100, threshold > 0 ? (total / threshold) * 100 : 0);
  const freeShip = threshold > 0 && total >= threshold;
  const totalItems = items.reduce((a, i) => a + i.quantity, 0);
  // O que muda o frete: itens, quantidades e cupom (o frete grátis conta o cupom).
  // Do carrinho gravado: a cotação do servidor lê o que está salvo.
  const shipSignature = `${(cart?.items ?? []).map(i => `${i.sku}:${i.quantity}`).join(',')}|${cart?.couponCode ?? ''}`;
  const totalWithShipping = total + (shipCents ?? 0);

  if (loading || cartLoading || (items.length > 0 && !stockReady)) return <CartSkeleton />;

  // "Desfazer" some sozinho em 6 s; o tempo para com o mouse ou o foco nele.
  const undoBar = (
    <Toast
      open={!!lastRemoved}
      duration={6000}
      onTimeout={() => setLastRemoved(null)}
      resetKey={lastRemoved}
      from="above-mobile"
      className="fixed top-[72px] left-1/2 z-40 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 sm:top-auto sm:bottom-[calc(1.5rem+env(safe-area-inset-bottom))]"
    >
      {/* Arrastar para o lado dispensa o aviso (antes ele não saía). */}
      {lastRemoved && (
        <SwipeToDismiss
          onDismiss={() => setLastRemoved(null)}
          className="flex items-center gap-3 rounded-full bg-ink py-1.5 pr-1.5 pl-5 text-paper shadow-lg"
        >
          <span className="min-w-0 flex-1 truncate text-[13px]">
            <span className="font-semibold">Item removido</span>
            <span className="text-paper/60"> · {lastRemoved.item.productName}</span>
          </span>
          <button
            type="button"
            onClick={undoRemove}
            className="relative h-10 shrink-0 rounded-full bg-paper/10 px-4 text-[13px] font-semibold text-paper transition-[background-color,scale] after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-[''] hover:bg-paper/20 active:scale-[0.96]"
          >
            Desfazer
          </button>
        </SwipeToDismiss>
      )}
    </Toast>
  );

  if (cartError) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 py-12 text-center">
        <p className="font-display mb-2 text-2xl text-ink">Não conseguimos abrir seu carrinho</p>
        <p className="mb-6 max-w-[36ch] text-[14px] leading-relaxed text-mid">
          Verifique sua conexão e tente de novo. Seus itens continuam salvos.
        </p>
        <button onClick={() => window.location.reload()} className="btn-primary">
          Tentar de novo
        </button>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center">
        <div className="border border-mist mb-6 flex h-16 w-16 items-center justify-center rounded-full">
          <svg
            aria-hidden="true"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            className="text-faint"
          >
            <path d="M6 2 3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" />
            <line x1="3" y1="6" x2="21" y2="6" />
            <path d="M16 10a4 4 0 01-8 0" />
          </svg>
        </div>
        <h1
          id="cart-empty-title"
          tabIndex={-1}
          className="font-display mb-3 text-3xl font-normal text-ink focus:outline-none"
        >
          Carrinho vazio
        </h1>
        <p className="mb-8 max-w-[28ch] text-sm leading-relaxed text-mid">
          Explore nossos produtos e escolha os seus lençóis.
        </p>
        <Link href="/produtos" className="btn-primary px-8 py-3.5 text-sm font-semibold tracking-wide">
          Ver produtos
        </Link>
        {!user && (
          <p className="mt-6 text-[13px] text-mid">
            Já tem conta?{' '}
            <button
              type="button"
              onClick={() => {
                setReturnTo('/carrinho');
                startNavigation('/entrar');
                router.push('/entrar');
              }}
              className="font-semibold text-clay underline-offset-4 hover:text-clay-d hover:underline"
            >
              Entre para ver o carrinho salvo
            </button>
          </p>
        )}
        {user && <MontarJunto cart={cart} user={user} />}
        <SugestoesVazio />
        {undoBar}
      </div>
    );
  }

  return (
    <div className="bg-paper min-h-screen">
      {/* Header */}
      <div className="border-mist border-b">
        {/* Mesmo cabeçalho do catálogo: rótulo, título e contagem embaixo */}
        <div className="container-shop py-6 sm:py-8">
          <p className="mb-2 text-[10px] font-semibold tracking-[0.24em] text-faint uppercase">Seu carrinho</p>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="font-display text-3xl leading-tight font-normal text-ink focus:outline-none sm:text-4xl"
          >
            Carrinho
          </h1>
          <p className="tabular-nums mt-2 text-[12px] font-semibold text-faint">
            {totalItems} {totalItems === 1 ? 'item' : 'itens'}
          </p>
        </div>
      </div>

      {/* Barra frete grátis */}
      {threshold > 0 && (
        <div className="border-mist border-b bg-warm/60">
          <div className="container-shop py-3">
            <div className="mb-2 flex items-center justify-between">
              <span className={`text-xs font-semibold ${freeShip ? 'text-ink' : 'text-mid'}`}>
                {freeShip ? (
                  <span className="flex items-center gap-1">
                    <svg
                      aria-hidden="true"
                      width="11"
                      height="11"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      className="text-clay"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    Frete grátis desbloqueado para este pedido
                  </span>
                ) : (
                  <>
                    <strong className="text-ink">{formatCurrency(remaining)}</strong> para frete grátis
                  </>
                )}
              </span>
              <span className="tabular-nums text-xs font-medium text-faint">{Math.round(progress)}%</span>
            </div>
            <div className="h-[3px] overflow-hidden rounded-full bg-mist/60">
              {/* transform em vez de width: a barra anda sem refazer o layout. */}
              <div
                className={`h-full origin-left rounded-full transition-[transform,background-color] duration-700 ease-out motion-reduce:duration-0 ${freeShip ? 'bg-clay' : 'bg-ink'}`}
                style={{ transform: `scaleX(${progress / 100})` }}
              />
            </div>
          </div>
        </div>
      )}

      <div className="container-shop py-8 pb-24">
        {/* Duas colunas a partir do tablet (antes a lista encolhia e o resumo
            ocupava a largura toda entre 768 e 1023px). */}
        <div className="grid grid-cols-1 items-start gap-10 md:grid-cols-[minmax(0,1fr)_300px] md:gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-16">
          {/* ── Itens ── */}
          <div>
            {itemError && (
              <p
                role="alert"
                className="border mb-2 rounded-2xl border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                {itemError}
              </p>
            )}
            {priceChanges.length > 0 && (
              <p
                role="status"
                className="border mb-2 rounded-2xl border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
              >
                {priceChanges.length === 1 ? (
                  <>
                    O preço de <strong>{priceChanges[0].productName}</strong> mudou de{' '}
                    {formatCurrency(priceChanges[0].from)} para {formatCurrency(priceChanges[0].to)}.
                  </>
                ) : (
                  <>
                    Alguns preços mudaram desde que você adicionou:{' '}
                    {priceChanges.map(c => `${c.productName} (agora ${formatCurrency(c.to)})`).join(', ')}.
                  </>
                )}
              </p>
            )}
            <div className="divide-y divide-mist/70">
              {items.map((item, index) => {
                const lineKey = item.note ? `${item.sku}::${item.note}` : item.sku;
                // Com 1 peça o − tira o item: mostra a lixeira, para o toque
                // não pegar ninguém de surpresa (e o leitor diz "Remover").
                const last = item.quantity <= 1;
                const stepper = (
                  <div className="border border-mist flex items-center overflow-hidden rounded-full">
                    <button
                      type="button"
                      onClick={() => stepQty(item, -1)}
                      className={`flex h-11 w-11 items-center justify-center text-mid transition-colors hover:bg-warm ${last ? 'hover:text-red-600' : 'hover:text-ink'}`}
                      aria-label={last ? `Remover ${item.productName}` : `Diminuir quantidade de ${item.productName}`}
                    >
                      {last ? (
                        <svg
                          aria-hidden="true"
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" />
                        </svg>
                      ) : (
                        <svg aria-hidden="true" width="12" height="2" viewBox="0 0 12 2" fill="currentColor">
                          <rect width="12" height="2" rx="1" />
                        </svg>
                      )}
                    </button>
                    <span aria-live="polite" className="tabular-nums w-9 text-center text-sm font-semibold text-ink">
                      <Rolling value={item.quantity} />
                    </span>
                    <button
                      type="button"
                      onClick={() => stepQty(item, 1)}
                      disabled={(lineAvailable(item, stockMap, items) ?? 99) <= item.quantity}
                      className="flex h-11 w-11 items-center justify-center text-mid transition-colors hover:bg-warm hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"
                      aria-label={`Aumentar quantidade de ${item.productName}`}
                    >
                      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
                        <path d="M6 0a1 1 0 011 1v4h4a1 1 0 110 2H7v4a1 1 0 11-2 0V7H1a1 1 0 010-2h4V1a1 1 0 011-1z" />
                      </svg>
                    </button>
                  </div>
                );
                return (
                  <div
                    key={lineKey}
                    className={`relative flex gap-4 py-6 transition-opacity sm:gap-5 ${removing === lineKey ? 'pointer-events-none opacity-40' : ''}`}
                  >
                    {/* Imagem. Mesmo destino do nome ao lado: fora do Tab e do
                      leitor de tela, senão cada item era anunciado duas vezes. */}
                    <Link
                      href={`/produtos/${item.productId}`}
                      tabIndex={-1}
                      aria-hidden="true"
                      className="border relative block h-24 w-20 shrink-0 overflow-hidden rounded-xl border-mist/60 bg-warm sm:h-28 sm:w-24"
                    >
                      {item.image ? (
                        <Image
                          src={item.image}
                          alt=""
                          fill
                          sizes="96px"
                          className="object-cover transition-transform duration-300 hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center">
                          <span className="font-display text-2xl text-faint/30">M</span>
                        </div>
                      )}
                    </Link>

                    {/* Info */}
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <Link
                        href={`/produtos/${item.productId}`}
                        className="line-clamp-2 pr-10 text-sm leading-snug font-semibold text-ink transition-colors hover:text-clay sm:pr-0"
                      >
                        {item.productName}
                      </Link>
                      {(item.variant?.size || item.variant?.colorName || item.variant?.color) && (
                        <p className="text-xs text-faint">
                          {variantLabel({
                            size: item.variant.size,
                            color: item.variant.color,
                            colorName: item.variant.colorName,
                          })}
                        </p>
                      )}
                      {(() => {
                        const product = productMap[item.productId];
                        if (product?.category !== 'Jogos de cama' || fronhas.length === 0) {
                          return <SwapNote note={item.note} image={item.swapImage} />;
                        }
                        const size = { fronhaCount: product.fronhaCount, variantSize: product.variants?.[0]?.size };
                        // A fronha precisa cobrir todos os jogos da linha (mesma conta do servidor).
                        const perUnit = swapPairsPerUnit(size);
                        const options = fronhaOptionsFrom(
                          fronhas,
                          sku => (fronhaStock[sku] ?? 99) - (item.quantity - 1) * perUnit,
                          perUnit,
                        );
                        return (
                          <div className="mt-1 max-w-sm">
                            <FronhaChooser
                              compact
                              options={options}
                              value={item.swapSku ?? null}
                              fronhaCount={getFronhaCount(size)}
                              defaultImage={product.images?.[0]}
                              disabled={swapping === lineKey}
                              onChange={sku => swapFronha(item, sku)}
                            />
                          </div>
                        );
                      })()}
                      {cart?.share && !cart.share.paidAt && cart.share.addedBy?.[item.sku] && (
                        <p className="text-xs text-mid">Colocado por {cart.share.addedBy[item.sku]}</p>
                      )}
                      {cart?.share && !cart.share.paidAt && (
                        <LikeButton names={cart.share.likes?.[item.sku] ?? []} me="" />
                      )}
                      {(() => {
                        if (activeMap[item.productId] === false) {
                          return (
                            <p className="text-xs font-semibold text-red-600">
                              Produto não está mais disponível, remova do carrinho
                            </p>
                          );
                        }
                        // Com fronha trocada, conta também o estoque dela: sem isso o
                        // checkout travava sem dizer qual linha estava em falta.
                        const avail = lineAvailable(item, stockMap, items);
                        if (avail === 0) {
                          return (
                            <p className="text-xs font-semibold text-red-600">Fora de estoque, remova do carrinho</p>
                          );
                        }
                        if (avail !== undefined && avail < item.quantity) {
                          return (
                            <p className="text-xs font-semibold text-red-600">
                              Só {avail} disponíve{avail === 1 ? 'l' : 'is'}, diminua a quantidade
                            </p>
                          );
                        }
                        const urgency = avail !== undefined ? getStockUrgency(avail) : null;
                        if (urgency) {
                          return (
                            <p
                              className={`flex items-center gap-1.5 text-[12px] font-medium ${urgency.level === 'critical' ? 'text-clay' : 'text-mid'}`}
                            >
                              <span
                                aria-hidden="true"
                                className={`h-1.5 w-1.5 shrink-0 rounded-full ${urgency.level === 'critical' ? 'bg-clay' : 'bg-amber-400'}`}
                              />
                              {urgency.text}
                            </p>
                          );
                        }
                        return null;
                      })()}
                      {/* Total da linha em destaque; preço unitário embaixo quando
                        há mais de uma peça (antes só o unitário, e com 2 peças
                        a conta não fechava com o subtotal). */}
                      <div className="mt-auto flex items-end justify-between gap-3 pt-1">
                        <div>
                          <p className="font-display tabular-nums text-[1.15rem] leading-none text-ink">
                            <Rolling value={item.unitPrice * item.quantity}>
                              {formatCurrency(item.unitPrice * item.quantity)}
                            </Rolling>
                          </p>
                          {item.quantity > 1 && (
                            <p className="tabular-nums mt-1 text-[11px] text-faint">
                              {item.quantity} × {formatCurrency(item.unitPrice)}
                            </p>
                          )}
                        </div>
                        {/* Celular: quantidade ao lado do preço, liberando a largura do nome */}
                        <div className="sm:hidden">{stepper}</div>
                      </div>
                    </div>

                    {/* Qtd + remove */}
                    <button
                      onClick={() => removeItem(item.sku, item.note)}
                      aria-label={`Remover ${item.productName}`}
                      data-remove-index={index}
                      className="absolute top-3.5 -right-2 flex h-11 w-11 items-center justify-center rounded-full text-faint transition-colors hover:bg-warm hover:text-red-600 sm:hidden"
                    >
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        aria-hidden="true"
                      >
                        <path d="M18 6L6 18M6 6l12 12" />
                      </svg>
                    </button>
                    <div className="hidden shrink-0 flex-col items-end justify-between sm:flex">
                      <button
                        onClick={() => removeItem(item.sku, item.note)}
                        aria-label={`Remover ${item.productName}`}
                        data-remove-index={index}
                        className="-mx-3 -my-3 rounded-full px-3 py-3 text-xs font-medium text-faint transition-colors hover:bg-warm hover:text-red-600"
                      >
                        Remover
                      </button>
                      {stepper}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Cupom */}
            <div className="mt-4 border-t border-mist/70 pt-4">
              {!couponOpen && !coupon ? (
                <button
                  onClick={() => setCouponOpen(true)}
                  className="-my-3.5 flex items-center gap-2 rounded-full py-3.5 pr-3 text-xs font-medium text-mid transition-colors hover:text-clay"
                >
                  <svg
                    aria-hidden="true"
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  >
                    <path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z" />
                    <circle cx="7" cy="7" r="1" fill="currentColor" stroke="none" />
                  </svg>
                  Adicionar cupom de desconto
                </button>
              ) : coupon ? (
                <div className="border flex animate-fade-in items-center justify-between rounded-2xl border-emerald-200 bg-emerald-50 px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <svg
                      aria-hidden="true"
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      className="shrink-0 text-emerald-700"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <div>
                      <span className="text-xs font-bold tracking-[0.1em] text-emerald-800">{coupon.code}</span>
                      <span className="ml-2 text-xs text-emerald-700">
                        {formatCurrency(coupon.discount)} de desconto
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      removeCoupon();
                      setCouponOpen(false);
                    }}
                    className="-mx-2 -my-3 rounded-full px-2 py-3 text-xs font-medium text-mid transition-colors hover:text-red-600"
                  >
                    Remover
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <div className="flex gap-2">
                    <input
                      value={couponCode}
                      onChange={e => {
                        setCouponCode(e.target.value);
                        setCouponError('');
                      }}
                      placeholder="Código do cupom"
                      aria-label="Código do cupom"
                      aria-invalid={!!couponError || undefined}
                      aria-describedby={couponError ? 'cupom-erro' : undefined}
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      autoComplete="off"
                      enterKeyHint="go"
                      className={`input flex-1 text-sm uppercase placeholder:text-faint placeholder:normal-case ${couponError ? '!border-red-400' : ''}`}
                      onKeyDown={e => e.key === 'Enter' && applyCoupon()}
                      autoFocus
                    />
                    <button
                      onClick={applyCoupon}
                      disabled={couponLoading || !couponCode.trim()}
                      className="inline-flex min-w-[84px] items-center justify-center rounded-full bg-ink px-4 py-2.5 text-[13px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-clay active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50"
                    >
                      {couponLoading ? <span className="spinner-sm" /> : 'Aplicar'}
                    </button>
                    <button
                      type="button"
                      aria-label="Fechar cupom"
                      onClick={() => {
                        setCouponOpen(false);
                        setCouponError('');
                      }}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:bg-warm hover:text-ink"
                    >
                      <svg
                        aria-hidden="true"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      >
                        <path d="M18 6L6 18M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                  {couponError && (
                    <p id="cupom-erro" role="alert" className="animate-fade-in text-xs text-red-600">
                      {couponError}
                    </p>
                  )}
                </div>
              )}
              {!couponOpen && couponError && (
                <p role="alert" className="mt-2 text-xs text-red-600">
                  {couponError}
                </p>
              )}
            </div>
          </div>

          {/* ── Resumo, sticky ── */}
          <div className="w-full lg:sticky lg:top-6">
            <div className="border border-mist overflow-hidden rounded-2xl bg-warm/30">
              <div className="border-mist border-b px-5 py-4">
                <h2 className="font-sans text-xs font-bold tracking-[0.2em] text-faint uppercase">Resumo do pedido</h2>
              </div>

              <div className="flex flex-col gap-3 px-5 py-4">
                <div className="flex justify-between text-sm text-mid">
                  <span>
                    Subtotal ({totalItems} {totalItems === 1 ? 'item' : 'itens'})
                  </span>
                  <span className="font-medium text-ink">
                    <Rolling value={subtotal}>{formatCurrency(subtotal)}</Rolling>
                  </span>
                </div>

                {coupon && (
                  <div className="flex justify-between text-sm text-emerald-700">
                    <span>Desconto ({coupon.code})</span>
                    <span className="font-semibold">−{formatCurrency(coupon.discount)}</span>
                  </div>
                )}

                {user && (
                  <CartShipping uid={user.uid} signature={shipSignature} freeShip={freeShip} onPrice={setShipCents} />
                )}
              </div>

              <div className="border-mist flex items-baseline justify-between border-t px-5 pt-4 pb-4">
                <span className="text-sm font-semibold text-ink">Total estimado</span>
                <span className="font-display text-2xl text-ink">
                  <Rolling value={totalWithShipping}>{formatCurrency(totalWithShipping)}</Rolling>
                </span>
              </div>
              <PaymentHint
                total={totalWithShipping}
                subtotal={subtotal}
                discount={discount}
                pixRule={pixRule}
                cardFees={cardFees}
                cardMin={cardMin}
              />

              <div className="px-5 pb-5">
                <ReservedUnitsNotice units={totalItems} limit={unitLimit} className="mb-3" />
                {hasUnavailableItem ? (
                  <div
                    className="flex h-14 w-full cursor-not-allowed items-center justify-center rounded-full bg-mist text-sm font-semibold text-faint"
                    title="Remova os itens indisponíveis pra continuar"
                  >
                    Remova os itens indisponíveis
                  </div>
                ) : unitLimit > 0 && totalItems > unitLimit ? (
                  <div className="flex h-14 w-full cursor-not-allowed items-center justify-center rounded-full bg-mist text-sm font-semibold text-faint">
                    Diminua para até {unitLimit} peças
                  </div>
                ) : pausedNotice ? (
                  <div role="status" className="border border-mist rounded-2xl bg-warm/60 px-4 py-3.5 text-center">
                    <p className="text-[13px] font-semibold text-ink">Compras pausadas no momento</p>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-mid">{pausedNotice}</p>
                  </div>
                ) : (
                  // Página inteira, não navegação do React: o checkout tem a
                  // própria política de segurança (CSP) para o formulário do
                  // cartão, e ela só vale quando o documento abre nele.
                  // O carregamento da página inteira leva um instante no celular:
                  // o botão responde na hora com o indicador, e um segundo toque
                  // não recomeça a navegação.
                  <a
                    href="/checkout"
                    aria-busy={goingToCheckout || undefined}
                    onClick={e => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      if (goingToCheckout) {
                        e.preventDefault();
                        return;
                      }
                      setGoingToCheckout(true);
                    }}
                    className={`flex h-14 w-full items-center justify-center rounded-full bg-ink text-sm font-semibold text-paper transition-[background-color,transform] duration-200 hover:bg-clay active:scale-[0.99] ${goingToCheckout ? 'pointer-events-none cursor-wait' : ''}`}
                  >
                    Finalizar compra
                    {goingToCheckout ? (
                      <span aria-hidden="true" className="spinner-sm ml-2.5" />
                    ) : (
                      <svg
                        aria-hidden="true"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        className="ml-2 opacity-60"
                      >
                        <path d="M5 12h14M12 5l7 7-7 7" />
                      </svg>
                    )}
                  </a>
                )}
              </div>
            </div>

            <div className="mt-5 text-center">
              <Link
                href="/produtos"
                className="-my-3.5 inline-block py-3.5 text-xs text-faint transition-colors hover:text-clay"
              >
                Continuar comprando
              </Link>
            </div>
            {user && <MontarJunto cart={cart} user={user} />}
          </div>
        </div>
      </div>
      {undoBar}
    </div>
  );
}

// Como dá para pagar, logo abaixo do total: o preço no PIX (com o desconto,
// quando o pedido chega no mínimo) e o parcelamento sem juros no cartão. Mesma
// regra do checkout: cartão a partir de R$ 100, parcela mínima de R$ 100,
// até 8x, sem juros até 3x (lib/payments/orderPricing).
function PaymentHint({
  total,
  subtotal,
  discount,
  pixRule,
  cardFees,
  cardMin,
}: {
  total: number;
  subtotal: number;
  discount: number;
  pixRule: { thresholdCents: number; pct: number } | null;
  cardFees: PublicCardFees;
  cardMin: number;
}) {
  // Mesma conta do pagamento: com o cupom, o PIX nunca abate o frete.
  const pixOff =
    pixRule && pixRule.pct > 0
      ? computePixDiscountCents(
          subtotal,
          { pixDiscountThresholdCents: pixRule.thresholdCents, pixDiscountPct: pixRule.pct },
          discount,
        )
      : 0;
  const pixPrice = pixOff > 0 ? total - pixOff : null;
  const hint = interestFreeHint(total, cardFees);
  // Abaixo do mínimo do cartão o checkout não oferece cartão: nada de parcela.
  const { n: noFee, perCents, totalCents: cardTotal } = total >= cardMin ? hint : { ...hint, n: 1 };
  if (!pixPrice && noFee < 2) return null;
  return (
    <ul className="-mt-1 flex flex-col gap-1.5 px-5 pb-4 text-[12.5px]">
      {pixPrice != null && (
        <li className="flex justify-between gap-3 text-emerald-700 dark:text-emerald-400">
          <span>No PIX ({pixRule!.pct}% off)</span>
          <span className="tabular-nums font-semibold">{formatCurrency(pixPrice)}</span>
        </li>
      )}
      {noFee >= 2 && (
        <li className="flex justify-between gap-3 text-mid">
          <span>No cartão</span>
          <span className="tabular-nums text-right">
            até {noFee}x de {formatCurrency(perCents)} sem juros
            {cardTotal > total && (
              <span className="block text-[11.5px] text-faint">total {formatCurrency(cardTotal)}</span>
            )}
          </span>
        </li>
      )}
    </ul>
  );
}

/** Linha do carrinho: o mesmo SKU com recados diferentes são linhas diferentes. */
function cartItemKey(i: CartItem) {
  return i.note ? `${i.sku}::${i.note}` : i.sku;
}

// Com o "Montar junto" ligado, o que o dono muda também entra no
// histórico que as outras pessoas veem.
/**
 * Muda o carrinho a partir do que está gravado agora, numa transação. Gravar
 * a lista da tela sobrescrevia o que outra aba ou quem monta junto tinha
 * acabado de pôr. `change` devolve null quando não há nada a gravar.
 */
async function changeCart(uid: string, change: (cart: Cart) => Record<string, unknown> | null) {
  const ref = doc(db, 'carts', uid);
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const update = change(snap.data() as Cart);
    if (update) tx.update(ref, update);
  });
}

function shareLog(share: Cart['share'], text: string) {
  if (!share || !text) return {};
  const entry = { by: share.ownerName || 'Dono', text, at: Date.now() };
  return { 'share.log': [...(share.log ?? []), entry].slice(-LOG_MAX), 'share.lastEdit': entry };
}
