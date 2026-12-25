'use client';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useEffect, useCallback, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import { WhatsAppInline } from '@/components/contact/WhatsApp';
import { SizeMeasures, lineForSize } from '@/components/product/SizeMeasures';
import { StockAlert } from '@/components/product/StockAlert';
import { useAuth } from '@/components/providers/AuthContext';
import { useAuthModal } from '@/components/providers/AuthModalContext';
import { startNavigation } from '@/components/ui/NavigationProgress';
import { Rolling } from '@/components/ui/Rolling';
import { readTypedCep, saveTypedCep } from '@/lib/cart/cartCep';
import {
  savePendingPurchase,
  readPendingPurchase,
  clearPendingPurchase,
  type PendingPurchase,
} from '@/lib/cart/pendingPurchase';
import { formatColorName } from '@/lib/catalog/colorNameMatch';
import { SIZE_LABEL } from '@/lib/catalog/productOptions';
import { trackAddToCart } from '@/lib/content/analytics';
import { loadFirestore } from '@/lib/firebase/lazyDb';
import { useCartCount } from '@/lib/hooks/useCartCount';
import { useOverlay } from '@/lib/hooks/useOverlay';
import { getStockUrgency } from '@/lib/inventory/stockUrgency';
import { defaultVariantId, restockVariants, variantStock } from '@/lib/inventory/variantStock';
import type { PublicCardFees } from '@/lib/payments/gatewayFees';
import { interestFreeHint } from '@/lib/payments/orderPricing';
import { maskCep, onlyDigits } from '@/lib/shared/masks';
import { estimatedDate } from '@/lib/shipping/deliveryDate';
import type { PackageLine } from '@/lib/shipping/packageContents';
import { formatCurrency } from '@/lib/utils/format';
import type { Product, InventoryItem, ProductVariant, CartItem } from '@/types';

import { StaffPriceInsight } from './StaffPriceInsight';

interface Props {
  product: Product;
  inventory: InventoryItem[];
  pixDiscountThresholdCents: number;
  pixDiscountPct: number;
  cardFees?: PublicCardFees; // taxa do cartão (Configurações), para a parcela bater com o checkout
  note?: string; // ex: "Fronha trocada: Floral Rosa", escolhida no JogoDeCamaFronhaPicker acima
  swapSku?: string; // SKU da fronha trocada, pra reservar estoque dela junto (ver JogoDeCamaBuyBox)
  maxQty?: number; // limite extra (ex: estoque da fronha trocada cobre só N jogos)
  swapImage?: string; // miniatura da fronha trocada, para o carrinho mostrar
  swapQtyPerUnit?: number; // quantas fronhas por unidade deste item (não multiplicado aqui — expandStockLines faz isso na hora de reservar/liberar)
  packageLines?: PackageLine[]; // o que vem no pacote de cada tamanho (cartão da embalagem), ver src/lib/shipping/packageContents.ts
  packageNote?: string; // observação das medidas (ex.: ±2 cm após lavagem)
}

interface ShipOption {
  carrier: string;
  label: string;
  priceCents: number;
  estimatedDays: number;
  tag?: 'local' | 'economico' | 'rapido';
  /** Retirada e entrega local: quando fica pronto ou chega (horário da loja). */
  whenLabel?: string;
}

// Mesmos selos do checkout.
const SHIP_TAG: Record<string, string> = { economico: 'Econômico', rapido: 'Mais rápido' };

export function BuyBox({
  product,
  inventory,
  pixDiscountThresholdCents,
  pixDiscountPct,
  cardFees,
  note,
  swapSku,
  swapImage,
  swapQtyPerUnit,
  maxQty,
  packageLines = [],
  packageNote,
}: Props) {
  // Carrinho e compra aceitam o convidado ("comprar sem cadastro").
  const { buyer: user, loading, startGuest } = useAuth();
  const router = useRouter();
  // Começa no primeiro tamanho com estoque: se o primeiro estivesse
  // esgotado, a página inteira parecia "Fora de estoque".
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(() =>
    defaultVariantId(product.id, product.variants, inventory),
  );
  const [addedQty, setAddedQty] = useState(0);
  // Contagem do carrinho antes e depois do último "Adicionar": o aviso abre
  // assim que a gravação termina, mas o número do carrinho só chega depois
  // (pelo listener) e o "Ver carrinho (N itens)" piscava o valor antigo.
  const [addedCount, setAddedCount] = useState<{ before: number; after: number } | null>(null);
  const [qtyState, setQty] = useState(1);
  const [adding, setAdding] = useState(false);
  const [buyingNow, setBuyingNow] = useState(false);
  const [addedOpen, setAddedOpen] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);
  const { requireAuth } = useAuthModal();
  const cartCount = useCartCount();
  const addedPanelRef = useRef<HTMLDivElement>(null);

  // ── Frete estimado ──
  const [cep, setCep] = useState('');
  const [shipLoading, setShipLoading] = useState(false);
  const [shipOptions, setShipOptions] = useState<ShipOption[] | null>(null);
  const [shipError, setShipError] = useState<string | null>(null);
  // CEP da última cotação: digitar o 8º número já cota (sem precisar achar
  // o botão; o teclado numérico do iPhone nem tem "Enter"), uma vez só.
  const quotedCep = useRef('');
  // Quantidade da última cotação e número do pedido de cotação: mudar a
  // quantidade depois de cotar refaz o cálculo, e a resposta de uma cotação
  // antiga que chega atrasada não sobrescreve a nova.
  const quotedQty = useRef(0);
  const shipSeq = useRef(0);

  // CEP já digitado neste aparelho (outro produto, carrinho): vem
  // preenchido até a pessoa mexer no campo. Só preenche, não cota sozinho.
  const savedCep = useSyncExternalStore(noSubscribe, readTypedCep, () => '');
  const [cepTouched, setCepTouched] = useState(false);
  const cepValue = cepTouched ? cep : savedCep;

  const selectedVariant = product.variants.find(v => v.id === selectedVariantId);
  // O que muda entre as variações: o botão mostra só isso.
  const sizesVary = new Set(product.variants.map(v => v.size)).size > 1;
  const colorsVary = new Set(product.variants.map(v => v.colorName ?? '')).size > 1;
  // Tamanho "Único" (fronha avulsa) não diz nada ao cliente: some do botão.
  const sizeMatters = product.variants.some(v => v.size !== 'unico');
  const variantLabel = (v: ProductVariant) => {
    const size = v.size === 'unico' ? '' : (SIZE_LABEL[v.size] ?? v.size);
    const color = v.colorName ? formatColorName(v.colorName) : '';
    if (!colorsVary && size) return size;
    if (colorsVary && !sizesVary) return color || size;
    return [size, color].filter(Boolean).join(' · ') || SIZE_LABEL[v.size] || v.size;
  };
  // Rótulo do "Adicionado": sem o "Único" da fronha avulsa e com a cor
  // escrita como nos botões.
  const addedLabel = selectedVariant
    ? [
        selectedVariant.size === 'unico' ? '' : (SIZE_LABEL[selectedVariant.size] ?? selectedVariant.size),
        selectedVariant.colorName ? formatColorName(selectedVariant.colorName) : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  // O que vem no pacote do tamanho escolhido (cartão da embalagem).
  const packageLine = lineForSize(
    packageLines,
    selectedVariant ? (SIZE_LABEL[selectedVariant.size] ?? selectedVariant.size) : undefined,
  );

  function getStock(variant: ProductVariant): number {
    return variantStock(product.id, variant.id, inventory);
  }

  const availableStock = Math.min(selectedVariant ? getStock(selectedVariant) : 0, maxQty ?? Infinity);
  const outOfStock = availableStock === 0;
  // "Avise-me" só quando a variação está esgotada de fato (no jogo de cama o
  // limite pode vir da fronha trocada, e aí não há o que avisar).
  const alertVariants = outOfStock ? restockVariants(product.id, product.variants, inventory, selectedVariantId) : [];
  const canAlert = alertVariants.length > 0;
  const urgency = getStockUrgency(availableStock);
  // Quantidade nunca passa do estoque atual (ex: trocou pra uma fronha com
  // menos estoque depois de escolher 3 jogos).
  const qty = Math.min(qtyState, Math.max(1, availableStock));

  const closeAdded = useCallback(() => setAddedOpen(false), []);
  const added = useOverlay({ open: addedOpen, onClose: closeAdded, panelRef: addedPanelRef });

  // Visitante clicou em comprar: a intenção fica guardada (pendingPurchase)
  // e é retomada quando a pessoa entra, nesta aba ou na aba aberta pelo
  // link de confirmação do cadastro, que volta para esta página.
  const replayedRef = useRef(false);
  // A mesma compra em memória, para o convidado criado agora (askLogin): o
  // produto entra mesmo com o localStorage bloqueado.
  const guestIntent = useRef<PendingPurchase | null>(null);
  useEffect(() => {
    if (!user || replayedRef.current) return;
    const pending = guestIntent.current ?? readPendingPurchase();
    guestIntent.current = null;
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

  // Visitante: vira convidado na hora (login anônimo, sem tela no meio) e a
  // compra segue sozinha pelo efeito acima. Antes o "Adicionar" abria o
  // login, e quem achava que precisava de cadastro desistia ali. O modal de
  // entrar só aparece se a sessão de convidado não abrir.
  async function askLogin(action: 'cart' | 'buy') {
    if (!selectedVariant) return;
    const pending = {
      productId: product.id,
      variantId: selectedVariant.id,
      qty,
      action,
      returnTo: window.location.pathname + window.location.search,
    };
    savePendingPurchase(pending);
    guestIntent.current = { ...pending, at: Date.now() };
    replayedRef.current = false;
    const busy = action === 'cart' ? setAdding : setBuyingNow;
    busy(true);
    if (await startGuest()) {
      // A sessão abriu; se a conta não chegar à tela (rede caiu no meio), o
      // botão não fica girando para sempre.
      setTimeout(() => {
        if (!replayedRef.current) busy(false);
      }, 15_000);
      return;
    }
    busy(false);
    guestIntent.current = null;
    requireAuth(
      () => {},
      action === 'cart'
        ? 'Entre ou continue sem cadastro. Depois disso o produto já entra sozinho.'
        : 'Entre ou continue sem cadastro para finalizar a compra.',
      { allowGuest: true },
    );
  }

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
  async function addItemToCart(variant: ProductVariant, finalQty: number): Promise<number> {
    if (!user) return 0;
    const sku = `${product.id}_${variant.id}`;
    const stock = Math.min(getStock(variant), maxQty ?? Infinity);
    // Uma escolha de fronha diferente vira uma linha separada no carrinho,
    // mesmo pro mesmo produto/variante — combinar quantidade ali juntaria
    // pedidos com trocas diferentes numa linha só, perdendo a informação.
    const lineKey = note ? `${sku}::${note}` : sku;
    const { db, doc, runTransaction, serverTimestamp } = await loadFirestore();
    const cartRef = doc(db, 'carts', user.uid);
    // Transação: ler e gravar o carrinho em dois passos soltos apagava o que
    // outra aba ou quem monta junto pôs entre a leitura e a gravação.
    const delta = await runTransaction(db, async tx => {
      const cartSnap = await tx.get(cartRef);
      const existingItems: CartItem[] = cartSnap.exists() ? (cartSnap.data().items ?? []) : [];
      const existing = existingItems.find(i => (i.note ? `${i.sku}::${i.note}` : i.sku) === lineKey);
      const newQty = Math.min(stock, (existing?.quantity ?? 0) + finalQty);
      const added = newQty - (existing?.quantity ?? 0);
      if (added <= 0) return 0;

      const newItem: CartItem = {
        productId: product.id,
        productName: product.name,
        sku,
        variant,
        quantity: newQty,
        unitPrice: product.price,
        image: product.images[0] ?? '',
        ...(note ? { note } : {}),
        ...(swapSku && swapQtyPerUnit ? { swapSku, swapQtyPerUnit, ...(swapImage ? { swapImage } : {}) } : {}),
      };

      const updatedItems = existing
        ? existingItems.map(i => ((i.note ? `${i.sku}::${i.note}` : i.sku) === lineKey ? newItem : i))
        : [...existingItems, newItem];

      tx.set(cartRef, { userId: user.uid, items: updatedItems, updatedAt: serverTimestamp() }, { merge: true });
      return added;
    });
    if (delta <= 0) return 0;
    trackAddToCart({
      sku,
      productId: product.id,
      productName: product.name,
      unitPriceCents: product.price,
      quantity: delta,
    });
    return delta;
  }

  async function addToCart(variant = selectedVariant, amount = qty) {
    if (loading) return;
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
    if (!user) {
      askLogin('buy');
      return;
    }
    if (!variant || getStock(variant) === 0) return;
    setBuyingNow(true);
    setCartError(null);
    try {
      await addItemToCart(variant, amount);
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

  // Celular: o 8º número já cota. O teclado numérico e a barra de compra
  // cobriam a resposta logo abaixo do campo, e a pessoa não via que tinha
  // calculado. Agora o teclado desce e a lista para inteira na tela.
  const shipListRef = useRef<HTMLDivElement>(null);
  const revealShip = useRef(false);
  async function calcShipping(value = cepValue, auto = false) {
    const clean = onlyDigits(value);
    revealShip.current = auto && clean.length === 8 && matchMedia('(pointer: coarse)').matches;
    if (revealShip.current && document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    if (clean.length !== 8) {
      setShipError('Digite os 8 números do CEP.');
      return;
    }
    quotedCep.current = clean;
    quotedQty.current = qty;
    const seq = ++shipSeq.current;
    // A cotação anterior fica na tela (apagada) até a nova chegar: a caixa
    // não encolhe e cresce de novo a cada cálculo.
    setShipLoading(true);
    setShipError(null);
    try {
      const res = await fetch(`/api/products/${product.id}/shipping-estimate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ destCep: clean, qty }),
      });
      const data = await res.json().catch(() => ({}));
      if (seq !== shipSeq.current) return;
      if (!res.ok) {
        setShipOptions(null);
        setShipError(data.error || 'Não deu para calcular o frete agora. Tente de novo em instantes.');
        return;
      }
      setShipOptions(data.options ?? []);
      if (revealShip.current) {
        revealShip.current = false;
        // Dois quadros: a lista nova já montou e o teclado já desceu.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
            shipListRef.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
          }),
        );
      }
      // O carrinho e o checkout aproveitam o CEP (lib/cart/cartCep.ts).
      saveTypedCep(clean);
    } catch {
      if (seq !== shipSeq.current) return;
      setShipOptions(null);
      setShipError('Sem conexão. Confira a internet e tente de novo.');
    } finally {
      if (seq === shipSeq.current) setShipLoading(false);
    }
  }

  // Quantidade mudou depois de cotar: o prazo e o valor podem mudar (mais
  // peças, caixa maior). Espera os toques no +/− pararem antes de cotar.
  useEffect(() => {
    if (!shipOptions || !quotedCep.current || qty === quotedQty.current) return;
    const t = setTimeout(() => calcShipping(quotedCep.current), 400);
    return () => clearTimeout(t);
    // calcShipping é recriada a cada render e lê o qty desta renderização.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qty, shipOptions]);

  // Enquanto o listener ainda traz o número de antes, mostra o já somado.
  const shownCartCount = addedCount && cartCount === addedCount.before ? addedCount.after : cartCount;

  const cepMasked = maskCep(cepValue);
  const busy = adding || buyingNow;

  if (product.variants.length === 0) {
    return <p className="text-[13px] text-faint">Nenhuma variação cadastrada para este produto.</p>;
  }

  return (
    <>
      {/* ── Buy box: cartão único, estilo Amazon/ML, com tudo que decide a compra ── */}
      <div className="flex flex-col gap-5 md:rounded-2xl md:border md:border-mist md:bg-paper md:p-7">
        {/* Preço: o do cartão é o preço cheio e o PIX aparece como desconto
            sobre ele (Lei 10.962/2004, art. 5º-A, da Lei 13.455/2017: o
            desconto pela forma de pagamento é informado antes). Assim
            ninguém acha que o preço "sobe" no cartão. */}
        <div>
          <p className="font-display tabular-nums text-[2rem] leading-none font-normal tracking-[-0.02em] text-ink">
            <StaffPriceInsight productId={product.id}>
              <Rolling value={cardTotal}>{formatCurrency(cardTotal)}</Rolling>
            </StaffPriceInsight>
          </p>
          <p className="mt-1.5 text-[12px] text-mid">
            {maxInstall > 1 ? (
              <>
                em até{' '}
                <strong className="tabular-nums text-ink">
                  {maxInstall}x de <Rolling value={installVal}>{formatCurrency(installVal)}</Rolling>
                </strong>{' '}
                sem juros no cartão
              </>
            ) : (
              'à vista no cartão'
            )}
          </p>
          <p className="border mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 text-[12.5px] leading-snug text-mid">
            <PixIcon />
            <span>
              <strong className="tabular-nums text-[15px] text-ink">
                <Rolling value={pixTotal}>{formatCurrency(pixTotal)}</Rolling>
              </strong>{' '}
              no PIX
            </span>
            {cardTotal > pixTotal && (
              <span className="tabular-nums font-semibold text-emerald-800">
                economize <Rolling value={cardTotal - pixTotal}>{formatCurrency(cardTotal - pixTotal)}</Rolling>
              </span>
            )}
          </p>
          {/* A linha existe desde a 1ª unidade (vazia): antes ela surgia no
              primeiro "+" e empurrava o próprio "+" 20 px para baixo do dedo. */}
          <p
            aria-hidden={qty > 1 ? undefined : true}
            className={`tabular-nums mt-1.5 text-[11.5px] text-faint transition-opacity duration-150 ${qty > 1 ? '' : 'opacity-0'}`}
          >
            {qty > 1 ? <>Total de {qty} unidades</> : '\u00a0'}
          </p>
        </div>

        {/* Estoque */}
        {/* Última unidade: o aviso "respira" três vezes e para (piscar sem
            fim distrai e, passados 5 s, pede botão de pausar, WCAG 2.2.2). */}
        <div
          className={`-mt-1 flex items-center gap-2 ${urgency?.level === 'critical' ? 'animate-pulse-subtle [animation-iteration-count:3]' : ''}`}
        >
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${outOfStock ? 'bg-red-400' : urgency?.level === 'critical' ? 'bg-clay' : urgency?.level === 'warning' ? 'bg-amber-400' : 'bg-green-500'}`}
          />
          <span
            className={`text-[12px] font-medium ${urgency?.level === 'critical' ? 'font-semibold text-clay' : 'text-mid'}`}
          >
            {outOfStock ? 'Fora de estoque' : urgency ? urgency.text : 'Em estoque'}
          </span>
        </div>

        {canAlert && (
          <StockAlert
            // Trocou de variação esgotada: o aviso já vem nela.
            key={selectedVariant?.id}
            productId={product.id}
            defaultVariantId={selectedVariant?.id}
            options={alertVariants.map(v => ({
              id: v.id,
              label: [SIZE_LABEL[v.size] ?? v.size, v.colorName].filter(Boolean).join(' · '),
            }))}
          />
        )}

        {/* Variante */}
        <div className="border-mist border-t pt-5">
          {product.variants.length === 1 ? (
            // Uma variação só (o normal: cada produto é um tamanho): nada a
            // escolher, então nada de botão. O tamanho e a cor aparecem como texto.
            (() => {
              const v = product.variants[0];
              const color = v.colorName ? formatColorName(v.colorName) : '';
              const size = v.size === 'unico' ? '' : (SIZE_LABEL[v.size] ?? v.size);
              return (
                <div className="flex items-baseline justify-between gap-3">
                  <p className="flex items-baseline gap-2.5">
                    <span className="label">{size ? 'Tamanho' : 'Cor'}</span>
                    <span className="text-[15px] font-semibold text-ink">{size || color}</span>
                  </p>
                  {size && color && (
                    <p className="text-[12px] text-mid">
                      Cor: <span className="font-medium text-ink">{color}</span>
                    </p>
                  )}
                </div>
              );
            })()
          ) : (
            <>
              {/* Só o que varia vai no botão: com uma cor só, "Casal" em vez de
                  "Casal · Bege" (a cor aparece uma vez, ao lado do título). */}
              {(() => {
                const fixedColor =
                  !colorsVary && product.variants[0]?.colorName ? formatColorName(product.variants[0].colorName) : '';
                return (
                  <div className="mb-3 flex items-baseline justify-between gap-3">
                    <p className="label">
                      {sizesVary && colorsVary ? 'Tamanho e cor' : colorsVary || !sizeMatters ? 'Cor' : 'Tamanho'}
                    </p>
                    {fixedColor && sizeMatters && (
                      <p className="text-[12px] text-mid">
                        Cor: <span className="font-medium text-ink">{fixedColor}</span>
                      </p>
                    )}
                  </div>
                );
              })()}
              <div className="flex flex-wrap gap-2">
                {product.variants.map(variant => {
                  const stock = getStock(variant);
                  const isSelected = variant.id === selectedVariantId;
                  const unavailable = stock === 0;
                  return (
                    <button
                      key={variant.id}
                      // Esgotada também se escolhe: é assim que o "avise-me"
                      // daquela variação aparece. O comprar fica desligado.
                      onClick={() => {
                        setSelectedVariantId(variant.id);
                        setQty(1);
                      }}
                      title={unavailable ? 'Esgotado: escolha para ser avisado' : undefined}
                      aria-label={unavailable ? `${variantLabel(variant)} (esgotado)` : undefined}
                      aria-pressed={isSelected}
                      className={[
                        // 44px de altura (toque no celular); a troca de cor é
                        // curta e o aperto dá um leve "afundar".
                        'relative min-h-11 rounded-full border px-4 py-2.5 text-[13px] font-medium transition-[background-color,border-color,color,scale] duration-150 ease-out active:scale-[0.97]',
                        isSelected && unavailable
                          ? 'border-ink bg-warm text-faint'
                          : isSelected
                            ? 'border-ink bg-ink text-paper'
                            : unavailable
                              ? 'border-mist text-faint hover:border-ink/40'
                              : 'border-mist text-mid hover:border-ink/50 hover:text-ink',
                      ].join(' ')}
                    >
                      {unavailable && (
                        <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-full">
                          <span className="absolute top-[calc(50%-0.5px)] left-0 h-px w-[141%] origin-left translate-x-[-10%] rotate-[-27deg] bg-mist" />
                        </span>
                      )}
                      <span className="inline-flex items-center gap-2">{variantLabel(variant)}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
          {/* O que vem no pacote do tamanho escolhido (cartão da embalagem). */}
          {packageLine ? (
            <SizeMeasures line={packageLine} note={packageNote} />
          ) : (
            // Inline: o pontilhado acompanha só o texto, não a largura toda.
            <p className="mt-2.5 text-[11.5px] text-pretty">
              <Link
                href="/guia-de-tamanhos"
                className="relative border-b border-dotted border-faint-l text-faint transition-colors before:absolute before:inset-x-0 before:-inset-y-3 before:content-[''] hover:border-clay hover:text-clay"
              >
                Não sabe seu tamanho? Meça o colchão e a gente te diz
              </Link>
            </p>
          )}
        </div>

        {/* Quantidade */}
        {!outOfStock && (
          <div className="border-mist flex items-center justify-between gap-3 border-t pt-5">
            {/* O aviso do desconto no PIX mora aqui, ao lado do "+" que faz
                ele mudar. Antes ficava acima, perto do preço, e surgia no
                "+" que passava da metade do valor: empurrava o próprio "+"
                para baixo do dedo. O espaço fica reservado desde o começo
                (só nos produtos em que o desconto dá para alcançar) e o
                valor que falta rola a cada unidade. Só fala do desconto
                quando ele está perto: "10% a partir de R$ 1.800" num item
                de R$ 189 desanimava em vez de ajudar. */}
            <div className="min-w-0">
              <p className="label">Quantidade</p>
              {pixReachable && (
                <p
                  aria-live="polite"
                  className="flex min-h-[28px] items-start gap-1.5 text-[11.5px] leading-[14px] text-mid"
                >
                  {pixNear && <PixIcon className="animate-measure-in mt-px" />}
                  {pixEligible ? (
                    <span key="ok" className="animate-measure-in">
                      {pixDiscountPct}% off no PIX, já no preço acima
                    </span>
                  ) : pixNear ? (
                    <span key="falta" className="animate-measure-in">
                      Faltam{' '}
                      <strong className="tabular-nums text-ink">
                        <Rolling value={pixMissing}>{formatCurrency(pixMissing)}</Rolling>
                      </strong>{' '}
                      para {pixDiscountPct}% off no PIX
                    </span>
                  ) : null}
                </p>
              )}
            </div>
            <div className="border border-mist flex items-center overflow-hidden rounded-full">
              <button
                onClick={() => setQty(Math.max(1, qty - 1))}
                disabled={qty <= 1}
                className="flex h-11 w-11 items-center justify-center rounded-full text-xl font-light text-mid transition-[background-color,color,scale] duration-150 hover:bg-warm hover:text-ink active:scale-90 disabled:pointer-events-none disabled:opacity-30"
                aria-label="Diminuir quantidade"
              >
                −
              </button>
              <span aria-live="polite" className="tabular-nums w-10 text-center text-[13px] font-semibold text-ink">
                <span className="sr-only">Quantidade: </span>
                <Rolling value={qty} />
              </span>
              <button
                onClick={() => setQty(Math.min(availableStock, qty + 1))}
                disabled={qty >= availableStock}
                className="flex h-11 w-11 items-center justify-center rounded-full text-xl font-light text-mid transition-[background-color,color,scale] duration-150 hover:bg-warm hover:text-ink active:scale-90 disabled:pointer-events-none disabled:opacity-30"
                aria-label="Aumentar quantidade"
              >
                +
              </button>
            </div>
          </div>
        )}

        {/* CTAs, padrão "Comprar agora" + "Adicionar ao carrinho" (Amazon).
            Em mobile essas ações moram só na barra fixa abaixo, pra não duplicar o CTA. */}
        <div className="border-mist hidden flex-col gap-2 border-t pt-5 sm:flex">
          {/* Enquanto adiciona, o botão continua habilitado (aria-disabled e
              o clique ignorado): desabilitar tirava o foco dele, e ao fechar
              o "Adicionado" o foco caía no topo da página. Também não fica
              mais cinza por um instante, o que parecia erro. */}
          <button
            onClick={() => {
              if (!busy) buyNow();
            }}
            disabled={outOfStock || !selectedVariant || loading}
            aria-disabled={busy || undefined}
            className={[
              'w-full h-12 rounded-full text-[14px] font-semibold border transition-[background-color,border-color,color,scale] duration-150 flex items-center justify-center gap-2',
              outOfStock || !selectedVariant
                ? 'cursor-not-allowed bg-warm text-faint border-mist'
                : buyingNow
                  ? 'cursor-wait bg-ink text-paper border-ink'
                  : adding
                    ? 'cursor-wait bg-ink text-paper border-ink'
                    : 'bg-ink text-paper border-ink hover:bg-clay hover:border-clay active:scale-[0.97]',
            ].join(' ')}
          >
            {/* Texto num span só: com o "agora" separado, o gap do flex
                somava ao espaço e ficava "Comprar  agora". */}
            {buyingNow ? (
              <>
                <span className="spinner" />
                Preparando…
              </>
            ) : (
              <span>
                Comprar<span className="hidden min-[380px]:inline"> agora</span>
              </span>
            )}
          </button>
          <button
            onClick={() => {
              if (!busy) addToCart();
            }}
            disabled={outOfStock || !selectedVariant || loading}
            aria-disabled={busy || undefined}
            className={[
              'w-full h-12 rounded-full text-[14px] font-semibold border transition-[background-color,border-color,color,scale] duration-150 flex items-center justify-center gap-2',
              outOfStock || !selectedVariant
                ? 'cursor-not-allowed bg-warm text-faint border-mist'
                : busy
                  ? 'cursor-wait bg-paper text-ink border-ink'
                  : 'bg-paper text-ink border-ink hover:bg-warm active:scale-[0.97]',
            ].join(' ')}
          >
            {outOfStock ? (
              'Fora de estoque'
            ) : adding ? (
              <>
                <span className="spinner-dark" />
                Adicionando…
              </>
            ) : (
              'Adicionar ao carrinho'
            )}
          </button>
          {cartError && (
            <p role="alert" className="text-[12px] leading-snug text-red-600">
              {cartError}
            </p>
          )}
        </div>

        {/* Confiança logo abaixo da compra. A política de trocas fica no rodapé
            e na página do pedido, sem selo de destaque aqui. */}
        <ul className="-mt-1 flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-mid">
          {[
            {
              href: null,
              label: 'Envio com rastreio',
              icon: (
                <>
                  <rect x="1" y="3" width="15" height="13" />
                  <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                  <circle cx="5.5" cy="18.5" r="2.5" />
                  <circle cx="18.5" cy="18.5" r="2.5" />
                </>
              ),
            },
            {
              href: null,
              label: 'Compra segura',
              icon: (
                <>
                  <rect x="3" y="11" width="18" height="11" rx="2" />
                  <path d="M7 11V7a5 5 0 0110 0v4" />
                </>
              ),
            },
          ].map(t => {
            const inner = (
              <>
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="shrink-0 text-clay"
                >
                  {t.icon}
                </svg>
                {t.label}
              </>
            );
            return (
              <li key={t.label}>
                {t.href ? (
                  <Link
                    href={t.href}
                    className="-my-2 inline-flex items-center gap-1.5 py-2 underline-offset-4 hover:text-ink hover:underline"
                  >
                    {inner}
                  </Link>
                ) : (
                  <span className="inline-flex items-center gap-1.5">{inner}</span>
                )}
              </li>
            );
          })}
        </ul>

        {/* Dúvida antes de comprar: conversa já abre com o produto. */}
        <WhatsAppInline
          className="-mt-2 self-start"
          message={`Olá! Tenho uma dúvida sobre o ${product.name}: ${process.env.NEXT_PUBLIC_APP_URL ?? 'https://mikma.com.br'}/produtos/${product.id}`}
        />

        {/* Calculadora de frete, padrão Amazon/ML "Calcule o frete" */}
        <div className="border-mist border-t pt-5">
          <p className="label mb-2.5">Calcular frete e prazo</p>
          <div className="flex gap-2">
            <input
              value={cepMasked}
              onChange={e => {
                setCep(e.target.value);
                setCepTouched(true);
                setShipError(null);
                const d = onlyDigits(e.target.value);
                if (d.length === 8 && d !== quotedCep.current && !shipLoading) calcShipping(d, true);
              }}
              onKeyDown={e => {
                if (e.key === 'Enter') calcShipping();
              }}
              placeholder="00000-000"
              aria-label="CEP para calcular o frete"
              aria-invalid={shipError ? true : undefined}
              aria-describedby={shipError ? `frete-erro-${product.id}` : undefined}
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={9}
              className={`border bg-paper h-11 min-w-0 flex-1 appearance-none rounded-full px-4 text-[13px] text-ink transition-[border-color,box-shadow] placeholder:text-faint focus:ring-2 focus:outline-none ${shipError ? 'border-red-400 focus:ring-red-400/20' : 'border-mist focus:border-clay/60 focus:ring-clay/[0.12]'}`}
            />
            {/* Largura fixa: o spinner no lugar do texto não muda o botão. */}
            <button
              onClick={() => {
                if (!shipLoading) calcShipping();
              }}
              aria-disabled={shipLoading || undefined}
              className="border flex h-11 w-[6.25rem] shrink-0 items-center justify-center rounded-full border-ink text-[12px] font-semibold text-ink transition-[background-color,scale] duration-150 hover:bg-warm active:scale-[0.97] aria-disabled:cursor-wait"
            >
              {shipLoading ? (
                <>
                  <span className="spinner-dark" aria-hidden="true" />
                  <span className="sr-only">Calculando</span>
                </>
              ) : (
                'Calcular'
              )}
            </button>
          </div>
          <a
            href="https://buscacepinter.correios.com.br/app/endereco/index.php"
            target="_blank"
            rel="noopener noreferrer"
            className="-mt-0.5 -mb-3 inline-block py-3 text-[11px] text-faint underline underline-offset-2 transition-colors hover:text-clay"
          >
            Não sei meu CEP
          </a>

          {shipError && (
            <p id={`frete-erro-${product.id}`} role="alert" className="mt-2 text-[12px] text-red-600">
              {shipError}
            </p>
          )}

          {/* Região viva: o leitor de tela anuncia as opções quando chegam.
              Recalculando, a lista anterior fica apagada até a nova. */}
          {/* scroll-mb: para acima da barra de compra fixa do celular. */}
          <div ref={shipListRef} aria-live="polite" aria-busy={shipLoading || undefined} className="scroll-mb-28">
            {shipOptions && shipOptions.length > 0 && (
              <div
                className={`border border-mist mt-3 flex animate-fade-in flex-col divide-y divide-mist overflow-hidden rounded-2xl transition-opacity duration-150 ${shipLoading ? 'opacity-50' : ''}`}
              >
                {shipOptions.map(o => (
                  <div key={`${o.carrier}-${o.label}`} className="flex items-center justify-between px-3 py-2.5">
                    <div>
                      <p className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-ink">
                        {o.label}
                        {o.tag && SHIP_TAG[o.tag] && (
                          <span className="rounded-full bg-clay/10 px-2 py-px text-[10px] font-semibold whitespace-nowrap text-clay">
                            {SHIP_TAG[o.tag]}
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-faint">
                        {o.whenLabel ??
                          (o.estimatedDays === 0
                            ? 'Hoje'
                            : `${o.estimatedDays} ${o.estimatedDays === 1 ? 'dia útil' : 'dias úteis'} · chega até ${estimatedDate(o.estimatedDays)}`)}
                      </p>
                    </div>
                    {/* Recotado (mudou a quantidade): o valor rola em vez de trocar seco. */}
                    <span className="tabular-nums text-[13px] font-semibold text-ink">
                      {o.priceCents === 0 ? (
                        'Grátis'
                      ) : (
                        <Rolling value={o.priceCents}>{formatCurrency(o.priceCents)}</Rolling>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {shipOptions && shipOptions.length === 0 && (
              <p className="mt-2 text-[12px] text-mid">
                Ainda não entregamos nesse CEP. Confira o número ou chame a gente no WhatsApp.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* ── Barra fixa mobile, padrão universal de PDP de marketplace ── */}
      <div
        data-mobile-buybar
        className="bg-paper border-mist fixed inset-x-0 bottom-0 z-40 flex items-center gap-2 border-t px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(0,0,0,0.06)] min-[380px]:gap-3 sm:hidden"
      >
        {cartError && (
          <p
            role="alert"
            className="absolute inset-x-0 bottom-full border-t border-red-200 bg-red-50 px-4 py-2 text-[12px] leading-snug text-red-700"
          >
            {cartError}
          </p>
        )}
        {/* Largura do preço: a parcela quebra embaixo dele, sem invadir os botões. */}
        <div className="w-min shrink-0">
          <p className="font-display tabular-nums text-[1.2rem] leading-none whitespace-nowrap text-ink">
            <StaffPriceInsight productId={product.id}>
              <Rolling value={cardTotal}>{formatCurrency(cardTotal)}</Rolling>
            </StaffPriceInsight>
          </p>
          <p className="tabular-nums mt-1 text-[10px] leading-tight font-semibold whitespace-nowrap text-emerald-800">
            <Rolling value={pixTotal}>{formatCurrency(pixTotal)}</Rolling> no PIX
          </p>
        </div>
        {!outOfStock && (
          <button
            onClick={() => {
              if (!busy) addToCart();
            }}
            disabled={!selectedVariant || loading}
            aria-disabled={busy || undefined}
            aria-label="Adicionar ao carrinho"
            // Largura mínima do texto: trocar "Adicionar" pelo spinner não
            // encolhe o botão nem empurra o "Comprar agora".
            className="border flex h-11 min-w-[7.25rem] shrink-0 items-center justify-center gap-1.5 rounded-full border-ink px-3 text-[13px] font-semibold text-ink transition-[background-color,scale] duration-150 hover:bg-warm active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 aria-disabled:cursor-wait min-[380px]:px-4"
          >
            {/* Só o ícone parecia "ir para o carrinho" ao lado do Comprar agora. */}
            {adding ? (
              <span className="spinner-dark" />
            ) : (
              <>
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M12 5v14M5 12h14" />
                </svg>
                Adicionar
              </>
            )}
          </button>
        )}
        {canAlert ? (
          // Esgotado: em vez de um botão morto, leva ao "avise-me" e foca o e-mail.
          <button
            onClick={() => {
              const input = document.getElementById(`alerta-${product.id}`) as HTMLInputElement | null;
              input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              input?.focus({ preventScroll: true });
            }}
            className="border h-11 flex-1 rounded-full border-ink text-[14px] font-semibold text-ink transition-[background-color,scale] duration-150 hover:bg-warm active:scale-[0.98]"
          >
            Avise-me quando chegar
          </button>
        ) : (
          <button
            onClick={() => {
              if (!busy) buyNow();
            }}
            disabled={outOfStock || !selectedVariant || loading}
            aria-disabled={busy || undefined}
            className={[
              'flex-1 h-11 whitespace-nowrap px-3 min-[380px]:px-4 rounded-full text-[14px] font-semibold transition-[background-color,scale] duration-150 aria-disabled:cursor-wait',
              outOfStock || !selectedVariant
                ? 'cursor-not-allowed bg-warm text-faint'
                : 'bg-ink text-paper active:scale-[0.98]',
            ].join(' ')}
          >
            {outOfStock ? (
              'Fora de estoque'
            ) : buyingNow ? (
              <span className="inline-flex items-center gap-2">
                <span className="spinner" />
                Preparando…
              </span>
            ) : (
              <>
                Comprar<span className="hidden min-[380px]:inline"> agora</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* ── Modal: item adicionado ── */}
      {added.mounted &&
        createPortal(
          <div
            className="overlay-backdrop fixed inset-0 z-[80] flex items-end justify-center sm:items-center"
            data-state={added.state}
            onClick={closeAdded}
          >
            <div
              ref={addedPanelRef}
              tabIndex={-1}
              role="dialog"
              aria-modal="true"
              aria-labelledby="added-title"
              data-variant="responsive"
              className="bg-paper overlay-panel w-full overflow-hidden rounded-t-3xl pb-[env(safe-area-inset-bottom)] shadow-modal sm:mx-4 sm:max-w-sm sm:rounded-3xl sm:pb-0"
              onClick={e => e.stopPropagation()}
            >
              {/* Alça do bottom sheet no celular */}
              <span aria-hidden="true" className="mx-auto mt-2.5 block h-1 w-10 rounded-full bg-mist-d sm:hidden" />
              <div className="px-6 pt-5 pb-5 sm:pt-6">
                <div className="mb-4 flex items-center gap-2.5">
                  <span className="animate-heart-pop flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      {/* O check se desenha. */}
                      <polyline className="check-draw" points="20 6 9 17 4 12" />
                    </svg>
                  </span>
                  <h3 id="added-title" className="font-display text-[1.25rem] leading-none font-normal text-ink">
                    Adicionado ao carrinho
                  </h3>
                </div>
                {/* O que entrou: foto, variação e valor */}
                <div className="flex items-center gap-3.5 rounded-2xl bg-warm/60 p-3">
                  <span className="relative h-[70px] w-14 shrink-0 overflow-hidden rounded-xl bg-warm">
                    {product.images[0] && (
                      <Image src={product.images[0]} alt="" fill sizes="56px" className="object-cover" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-[13.5px] leading-snug font-medium text-ink">{product.name}</p>
                    {/* Mesmo rótulo da página: sem "Único" na fronha avulsa e com
                      a cor escrita como no botão; a fronha trocada aparece. */}
                    {selectedVariant && <p className="mt-0.5 truncate text-[12px] text-mid">{addedLabel}</p>}
                    {note && <p className="mt-0.5 truncate text-[12px] text-mid">{note}</p>}
                    <p className="tabular-nums mt-1 text-[12.5px] text-ink">
                      {addedQty} × {formatCurrency(product.price)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2 px-6 pb-6">
                <button
                  type="button"
                  autoFocus
                  onClick={() => {
                    startNavigation('/carrinho');
                    router.push('/carrinho');
                  }}
                  className="border h-12 w-full rounded-full border-ink bg-ink text-[14px] font-semibold text-paper transition-[background-color,border-color,transform] duration-150 hover:border-clay hover:bg-clay active:scale-[0.98]"
                >
                  Ver carrinho
                  {shownCartCount > 0 ? ` (${shownCartCount} ${shownCartCount === 1 ? 'item' : 'itens'})` : ''}
                </button>
                <button
                  type="button"
                  onClick={closeAdded}
                  className="border border-mist h-12 w-full rounded-full text-[14px] font-semibold text-mid transition-[border-color,color,transform] duration-150 hover:border-ink/50 hover:text-ink active:scale-[0.98]"
                >
                  Continuar comprando
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function PixIcon({ className = '' }: { className?: string }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 512 512"
      className={`shrink-0 fill-[#32BCAD] ${className}`}
      aria-hidden="true"
    >
      <path d="M242.4 292.5C247.8 287.1 257.1 287.1 262.5 292.5L339.5 369.5C353.7 383.7 372.6 391.5 392.6 391.5H407.7L310.6 488.6C280.3 518.1 231.1 518.1 200.8 488.6L103.3 391.2H112.6C132.6 391.2 151.5 383.4 165.7 369.2L242.4 292.5zM262.5 218.9C256.1 224.4 247.9 224.5 242.4 218.9L165.7 142.2C151.5 127.1 132.6 120.2 112.6 120.2H103.3L200.7 22.76C231.1-7.586 280.3-7.586 310.6 22.76L407.8 119.9H392.6C372.6 119.9 353.7 127.7 339.5 141.9L262.5 218.9zM112.6 142.7C126.4 142.7 139.1 148.3 149.7 158.1L226.4 234.8C233.6 241.1 243 245.6 252.5 245.6C261.9 245.6 271.3 241.1 278.5 234.8L355.5 157.8C365.3 148.1 378.8 142.5 392.6 142.5H430.3L488.6 200.8C518.9 231.1 518.9 280.3 488.6 310.6L430.3 368.9H392.6C378.8 368.9 365.3 363.3 355.5 353.5L278.5 276.5C264.6 262.6 240.3 262.6 226.4 276.6L149.7 353.2C139.1 363 126.4 368.6 112.6 368.6H80.78L22.76 310.6C-7.586 280.3-7.586 231.1 22.76 200.8L80.78 142.7H112.6z" />
    </svg>
  );
}

const noSubscribe = () => () => {};
