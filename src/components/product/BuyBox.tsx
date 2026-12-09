'use client';
import { estimatedDate } from '@/lib/deliveryDate';
import { snowBurstFromButton } from '@/lib/christmasBurst';
import { StaffPriceInsight } from './StaffPriceInsight';
import { startNavigation } from '@/components/ui/NavigationProgress';
import { WhatsAppInline } from '@/components/contact/WhatsApp';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { formatColorName } from '@/lib/colorNameMatch';
import Image from 'next/image';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { loadFirestore } from '@/lib/firebase/lazyDb';
import { useAuth } from '@/lib/auth/AuthContext';
import { interestFreeHint } from '@/lib/orderPricing';
import type { PublicCardFees } from '@/lib/gatewayFees';
import { formatCurrency } from '@/lib/utils/format';
import { SIZE_LABEL } from '@/lib/productOptions';
import type { Product, InventoryItem, ProductVariant, CartItem } from '@/types';
import { getStockUrgency } from '@/lib/stockUrgency';
import { StockAlert } from '@/components/product/StockAlert';
import { trackAddToCart } from '@/lib/analytics';
import { useOverlay } from '@/lib/hooks/useOverlay';
import { useAuthModal } from '@/lib/auth/AuthModalContext';
import { useCartCount } from '@/lib/hooks/useCartCount';
import { savePendingPurchase, readPendingPurchase, clearPendingPurchase, type PendingPurchase } from '@/lib/pendingPurchase';
import { SizeMeasures, lineForSize } from '@/components/product/SizeMeasures';
import { saveTypedCep } from '@/lib/cartCep';
import type { PackageLine } from '@/lib/packageContents';
import { maskCep, onlyDigits } from '@/lib/masks';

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
  packageLines?: PackageLine[]; // o que vem no pacote de cada tamanho (cartão da embalagem), ver src/lib/packageContents.ts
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

export function BuyBox({ product, inventory, pixDiscountThresholdCents, pixDiscountPct, cardFees, note, swapSku, swapImage, swapQtyPerUnit, maxQty, packageLines = [], packageNote }: Props) {
  // Carrinho e compra aceitam o convidado ("comprar sem cadastro").
  const { buyer: user, loading, startGuest } = useAuth();
  const router = useRouter();
  // Começa no primeiro tamanho com estoque: se o primeiro estivesse
  // esgotado, a página inteira parecia "Fora de estoque".
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(() => {
    const inStock = product.variants.find(v => {
      const inv = inventory.find(i => i.sku === `${product.id}_${v.id}`);
      // Meio par de fronha (sobra de troca no solteiro) não dá para vender sozinho.
      return !!inv && inv.quantity - inv.reserved >= 1;
    });
    return (inStock ?? product.variants[0])?.id ?? null;
  });
  const [addedQty, setAddedQty] = useState(0);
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

  const selectedVariant = product.variants.find(v => v.id === selectedVariantId);
  // O que muda entre as variações: o botão mostra só isso.
  const sizesVary = new Set(product.variants.map(v => v.size)).size > 1;
  const colorsVary = new Set(product.variants.map(v => v.colorName ?? '')).size > 1;
  // Tamanho "Único" (fronha avulsa) não diz nada ao cliente: some do botão.
  const sizeMatters = product.variants.some(v => v.size !== 'unico');
  const variantLabel = (v: ProductVariant) => {
    const size = v.size === 'unico' ? '' : SIZE_LABEL[v.size] ?? v.size;
    const color = v.colorName ? formatColorName(v.colorName) : '';
    if (!colorsVary && size) return size;
    if (colorsVary && !sizesVary) return color || size;
    return [size, color].filter(Boolean).join(' · ') || SIZE_LABEL[v.size] || v.size;
  };
  // O que vem no pacote do tamanho escolhido (cartão da embalagem).
  const packageLine = lineForSize(packageLines, selectedVariant ? SIZE_LABEL[selectedVariant.size] ?? selectedVariant.size : undefined);

  function getStock(variant: ProductVariant): number {
    const sku = `${product.id}_${variant.id}`;
    const inv = inventory.find(i => i.sku === sku);
    if (!inv) return 0;
    return Math.max(0, Math.floor(inv.quantity - inv.reserved));
  }

  const availableStock = Math.min(selectedVariant ? getStock(selectedVariant) : 0, maxQty ?? Infinity);
  const outOfStock = availableStock === 0;
  // "Avise-me" só quando a variação está esgotada de fato (no jogo de cama o
  // limite pode vir da fronha trocada, e aí não há o que avisar).
  const canAlert = outOfStock && product.variants.some(v => getStock(v) === 0);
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
    if (pending.action === 'cart') addToCart(variant, pending.qty); else buyNow(variant, pending.qty);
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
      setTimeout(() => { if (!replayedRef.current) busy(false); }, 15_000);
      return;
    }
    busy(false);
    guestIntent.current = null;
    requireAuth(() => {}, action === 'cart'
      ? 'Entre ou continue sem cadastro. Depois disso o produto já entra sozinho.'
      : 'Entre ou continue sem cadastro para finalizar a compra.', { allowGuest: true });
  }

  // ── Preço, parcelamento e PIX, mesma lógica do checkout, uma única fonte de verdade visual ──
  const lineTotal = product.price * qty;
  // Só anuncia "sem juros" até a última parcela que é de fato sem juros
  // (lib/orderPricing: até 3x o mesmo total; de 4x, a taxa da parcela).
  // Com a taxa da operadora repassada, o total no cartão passa do preço:
  // aparece junto do "sem juros", para o anúncio não esconder a diferença
  // (CDC art. 31 e Lei 10.962/2004, art. 5º-A).
  const { n: maxInstall, perCents: installVal, totalCents: cardTotal } = interestFreeHint(lineTotal, cardFees);
  const pixEligible = pixDiscountThresholdCents > 0 && lineTotal >= pixDiscountThresholdCents;
  const pixDiscount = pixEligible ? Math.round(lineTotal * (pixDiscountPct / 100)) : 0;
  const pixTotal = lineTotal - pixDiscount;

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
    trackAddToCart({ sku, productId: product.id, productName: product.name, unitPriceCents: product.price, quantity: delta });
    return delta;
  }

  async function addToCart(variant = selectedVariant, amount = qty) {
    if (loading) return;
    if (!user) { askLogin('cart'); return; }
    if (!variant || getStock(variant) === 0) return;
    setAdding(true);
    setCartError(null);
    try {
      const n = await addItemToCart(variant, amount);
      if (n === 0) {
        // Antes mostrava "Adicionado" mesmo sem adicionar nada.
        setCartError('Você já tem no carrinho todo o estoque disponível deste item.');
      } else {
        setAddedQty(n);
        setAddedOpen(true);
        // Modo Natal: neve saindo do botão.
        snowBurstFromButton();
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
    if (!user) { askLogin('buy'); return; }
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

  async function calcShipping() {
    const clean = onlyDigits(cep);
    if (clean.length !== 8) { setShipError('Digite um CEP válido'); return; }
    setShipLoading(true); setShipError(null); setShipOptions(null);
    try {
      const res = await fetch(`/api/products/${product.id}/shipping-estimate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ destCep: clean, qty }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setShipError(data.error || 'Não foi possível calcular'); return; }
      setShipOptions(data.options ?? []);
      // O carrinho e o checkout aproveitam o CEP (lib/cartCep.ts).
      saveTypedCep(clean);
    } catch {
      setShipError('Erro de conexão. Tente de novo.');
    } finally {
      setShipLoading(false);
    }
  }

  const cepMasked = maskCep(cep);

  if (product.variants.length === 0) {
    return <p className="text-[13px] text-faint">Nenhuma variação cadastrada para este produto.</p>;
  }

  return (
    <>
      {/* ── Buy box: cartão único, estilo Amazon/ML, com tudo que decide a compra ── */}
      <div className="flex flex-col gap-5 md:rounded-2xl md:border md:border-mist md:bg-paper md:p-7">

        {/* Preço: PIX e cartão lado a lado, os dois valores antes de escolher
            (Lei 13.455/2017 e CDC art. 31: o preço diferente por forma de
            pagamento aparece antes, não só no checkout). */}
        <div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="border rounded-xl border-emerald-200 bg-emerald-50/60 px-3.5 py-3">
              <p className="flex items-center gap-1.5 text-[10.5px] font-semibold tracking-[0.12em] text-emerald-800 uppercase">
                <PixIcon />PIX
              </p>
              <p className="font-display tabular-nums mt-2 text-[1.3rem] leading-none tracking-[-0.02em] whitespace-nowrap text-ink min-[380px]:text-[1.55rem]">
                <StaffPriceInsight productId={product.id}>{formatCurrency(pixTotal)}</StaffPriceInsight>
              </p>
              <p className="mt-1.5 text-[11.5px] leading-snug text-mid">
                à vista{pixEligible && <span className="font-semibold text-emerald-800"> · {pixDiscountPct}% off</span>}
              </p>
            </div>
            <div className="border border-mist rounded-xl px-3.5 py-3">
              <p className="flex items-center gap-1.5 text-[10.5px] font-semibold tracking-[0.12em] text-mid uppercase">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>
                Cartão
              </p>
              <p className="font-display tabular-nums mt-2 text-[1.3rem] leading-none tracking-[-0.02em] whitespace-nowrap text-ink min-[380px]:text-[1.55rem]">{formatCurrency(cardTotal)}</p>
              <p className="mt-1.5 text-[11.5px] leading-snug text-mid">
                {maxInstall > 1 ? <>em até <strong className="text-ink">{maxInstall}x de {formatCurrency(installVal)}</strong> sem juros</> : 'à vista'}
              </p>
            </div>
          </div>
          {qty > 1 && <p className="mt-1.5 text-[11.5px] text-faint">Total de {qty} unidades ({formatCurrency(product.price)} cada no PIX)</p>}
          {/* Só fala do desconto quando ele está ao alcance: "10% a partir de
              R$ 1.800" num item de R$ 189 desanimava em vez de ajudar. */}
          {pixDiscountThresholdCents > 0 && lineTotal >= pixDiscountThresholdCents * 0.5 && (
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-warm/70 px-3.5 py-2.5 text-[12px] leading-snug text-mid">
              <PixIcon className="mt-px" />
              <span>
                {pixEligible ? (
                  <>Pedido acima de <strong className="text-ink">{formatCurrency(pixDiscountThresholdCents)}</strong>: {pixDiscountPct}% de desconto no PIX, já no preço acima</>
                ) : (
                  <>Faltam <strong className="text-ink">{formatCurrency(pixDiscountThresholdCents - lineTotal)}</strong> para {pixDiscountPct}% off no PIX</>
                )}
              </span>
            </p>
          )}
        </div>

        {/* Estoque */}
        <div className={`-mt-1 flex items-center gap-2 ${urgency?.level === 'critical' ? 'animate-pulse-subtle' : ''}`}>
          <span className={`h-2 w-2 shrink-0 rounded-full ${outOfStock ? 'bg-red-400' : urgency?.level === 'critical' ? 'bg-clay' : urgency?.level === 'warning' ? 'bg-amber-400' : 'bg-green-500'}`} />
          <span className={`text-[12px] font-medium ${urgency?.level === 'critical' ? 'font-semibold text-clay' : 'text-mid'}`}>
            {outOfStock ? 'Fora de estoque' : urgency ? urgency.text : 'Em estoque'}
          </span>
        </div>

        {canAlert && (
          <StockAlert
            productId={product.id}
            defaultVariantId={selectedVariant?.id}
            options={product.variants
              .filter(v => getStock(v) === 0)
              .map(v => ({ id: v.id, label: [SIZE_LABEL[v.size] ?? v.size, v.colorName].filter(Boolean).join(' · ') }))}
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
              const size = v.size === 'unico' ? '' : SIZE_LABEL[v.size] ?? v.size;
              return (
                <div className="flex items-baseline justify-between gap-3">
                  <p className="flex items-baseline gap-2.5">
                    <span className="label">{size ? 'Tamanho' : 'Cor'}</span>
                    <span className="text-[15px] font-semibold text-ink">{size || color}</span>
                  </p>
                  {size && color && <p className="text-[12px] text-mid">Cor: <span className="font-medium text-ink">{color}</span></p>}
                </div>
              );
            })()
          ) : (
            <>
              {/* Só o que varia vai no botão: com uma cor só, "Casal" em vez de
                  "Casal · Bege" (a cor aparece uma vez, ao lado do título). */}
              {(() => {
                const fixedColor = !colorsVary && product.variants[0]?.colorName ? formatColorName(product.variants[0].colorName) : '';
                return (
                  <div className="mb-3 flex items-baseline justify-between gap-3">
                    <p className="label">{sizesVary && colorsVary ? 'Tamanho e cor' : colorsVary || !sizeMatters ? 'Cor' : 'Tamanho'}</p>
                    {fixedColor && sizeMatters && <p className="text-[12px] text-mid">Cor: <span className="font-medium text-ink">{fixedColor}</span></p>}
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
                      onClick={() => { if (!unavailable) { setSelectedVariantId(variant.id); setQty(1); } }}
                      disabled={unavailable}
                      title={unavailable ? 'Fora de estoque' : undefined}
                      aria-pressed={isSelected}
                      className={[
                        'relative rounded-full border px-4 py-2.5 text-[13px] font-medium transition-all duration-150',
                        isSelected
                          ? 'border-ink bg-ink text-paper'
                          : unavailable
                          ? 'cursor-not-allowed border-mist text-faint'
                          : 'border-mist text-mid hover:border-ink/50 hover:text-ink',
                      ].join(' ')}
                    >
                      {unavailable && (
                        <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-full">
                          <span className="absolute top-[calc(50%-0.5px)] left-0 h-px w-[141%] origin-left translate-x-[-10%] rotate-[-27deg] bg-mist" />
                        </span>
                      )}
                      <span className="inline-flex items-center gap-2">
                        {variantLabel(variant)}
                      </span>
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
              <Link href="/guia-de-tamanhos" className="relative border-b border-dotted border-faint-l text-faint transition-colors before:absolute before:inset-x-0 before:-inset-y-3 before:content-[''] hover:border-clay-l hover:text-clay-l">
                Não sabe seu tamanho? Meça o colchão e a gente te diz
              </Link>
            </p>
          )}
        </div>

        {/* Quantidade */}
        {!outOfStock && (
          <div className="border-mist flex items-center justify-between border-t pt-5">
            <p className="label">Quantidade</p>
            <div className="border border-mist flex items-center overflow-hidden rounded-full">
              <button
                onClick={() => setQty(Math.max(1, qty - 1))}
                disabled={qty <= 1}
                className="flex h-11 w-11 items-center justify-center rounded-full text-xl font-light text-mid transition-colors hover:bg-warm hover:text-ink disabled:pointer-events-none disabled:opacity-30"
                aria-label="Diminuir"
              >
                −
              </button>
              <span className="tabular-nums w-10 text-center text-[13px] font-semibold text-ink">{qty}</span>
              <button
                onClick={() => setQty(Math.min(availableStock, qty + 1))}
                disabled={qty >= availableStock}
                className="flex h-11 w-11 items-center justify-center rounded-full text-xl font-light text-mid transition-colors hover:bg-warm hover:text-ink disabled:pointer-events-none disabled:opacity-30"
                aria-label="Aumentar"
              >
                +
              </button>
            </div>
          </div>
        )}

        {/* CTAs, padrão "Comprar agora" + "Adicionar ao carrinho" (Amazon).
            Em mobile essas ações moram só na barra fixa abaixo, pra não duplicar o CTA. */}
        <div className="border-mist hidden flex-col gap-2 border-t pt-5 sm:flex">
          <button
            onClick={() => buyNow()}
            disabled={outOfStock || adding || buyingNow || !selectedVariant || loading}
            className={[
              'w-full h-12 rounded-full text-[14px] font-semibold border transition-all duration-150 flex items-center justify-center gap-2',
              outOfStock || !selectedVariant
                ? 'cursor-not-allowed bg-warm text-faint border-mist'
                : buyingNow
                ? 'cursor-wait bg-ink/80 text-paper border-ink/80'
                : 'bg-ink text-paper border-ink hover:bg-clay hover:border-clay active:scale-[0.98]',
            ].join(' ')}
          >
            {buyingNow ? <><span className="spinner" />Preparando…</> : <>Comprar<span className="hidden min-[380px]:inline"> agora</span></>}
          </button>
          <button
            onClick={() => addToCart()}
            disabled={outOfStock || adding || buyingNow || !selectedVariant || loading}
            className={[
              'w-full h-12 rounded-full text-[14px] font-semibold border transition-all duration-150 flex items-center justify-center gap-2',
              outOfStock || !selectedVariant
                ? 'cursor-not-allowed bg-warm text-faint border-mist'
                : adding
                ? 'cursor-wait bg-warm text-faint border-mist'
                : 'bg-paper text-ink border-ink hover:bg-warm active:scale-[0.98]',
            ].join(' ')}
          >
            {outOfStock
              ? 'Fora de estoque'
              : adding
              ? <><span className="spinner-dark" />Adicionando…</>
              : 'Adicionar ao carrinho'}
          </button>
          {cartError && <p role="alert" className="text-[12px] leading-snug text-red-600">{cartError}</p>}
        </div>

        {/* Confiança logo abaixo da compra. A política de trocas fica no rodapé
            e na página do pedido, sem selo de destaque aqui. */}
        <ul className="-mt-1 flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-mid">
          {[
            { href: null, label: 'Envio com rastreio', icon: <><rect x="1" y="3" width="15" height="13" /><polygon points="16 8 20 8 23 11 23 16 16 16 16 8" /><circle cx="5.5" cy="18.5" r="2.5" /><circle cx="18.5" cy="18.5" r="2.5" /></> },
            { href: null, label: 'Compra segura', icon: <><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0110 0v4" /></> },
          ].map(t => {
            const inner = (
              <>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-clay">{t.icon}</svg>
                {t.label}
              </>
            );
            return (
              <li key={t.label}>
                {t.href
                  ? <Link href={t.href} className="-my-2 inline-flex items-center gap-1.5 py-2 underline-offset-4 hover:text-ink hover:underline">{inner}</Link>
                  : <span className="inline-flex items-center gap-1.5">{inner}</span>}
              </li>
            );
          })}
        </ul>

        {/* Dúvida antes de comprar: conversa já abre com o produto. */}
        <WhatsAppInline className="-mt-2 self-start"
          message={`Olá! Tenho uma dúvida sobre o ${product.name}: ${process.env.NEXT_PUBLIC_APP_URL ?? 'https://mikma.com.br'}/produtos/${product.id}`} />

        {/* Calculadora de frete, padrão Amazon/ML "Calcule o frete" */}
        <div className="border-mist border-t pt-5">
          <p className="label mb-2.5">Calcular frete e prazo</p>
          <div className="flex gap-2">
            <input
              value={cepMasked}
              onChange={e => setCep(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') calcShipping(); }}
              placeholder="00000-000"
              aria-label="CEP para calcular o frete"
              inputMode="numeric"
              maxLength={9}
              className="border border-mist bg-paper h-10 min-w-0 flex-1 appearance-none rounded-full px-4 text-[13px] text-ink transition-[border-color,box-shadow] placeholder:text-faint focus:border-clay/60 focus:ring-2 focus:ring-clay/[0.12] focus:outline-none"
            />
            <button
              onClick={calcShipping}
              disabled={shipLoading}
              className="border h-10 shrink-0 rounded-full border-ink px-5 text-[12px] font-semibold text-ink transition-colors hover:bg-warm disabled:opacity-50"
            >
              {shipLoading ? '…' : 'Calcular'}
            </button>
          </div>
          <a
            href="https://buscacepinter.correios.com.br/app/endereco/index.php"
            target="_blank" rel="noopener noreferrer"
            className="-mt-0.5 -mb-2 inline-block py-2 text-[11px] text-faint underline underline-offset-2 transition-colors hover:text-clay"
          >
            Não sei meu CEP
          </a>

          {shipError && <p className="mt-2 text-[12px] text-red-600">{shipError}</p>}

          {shipOptions && shipOptions.length > 0 && (
            <div className="border border-mist mt-3 flex flex-col divide-y divide-mist overflow-hidden rounded-2xl">
              {shipOptions.map((o, i) => (
                <div key={i} className="flex items-center justify-between px-3 py-2.5">
                  <div>
                    <p className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-ink">
                      {o.label}
                      {o.tag && SHIP_TAG[o.tag] && (
                        <span className="rounded-full bg-clay/10 px-2 py-px text-[10px] font-semibold whitespace-nowrap text-clay">{SHIP_TAG[o.tag]}</span>
                      )}
                    </p>
                    <p className="text-[11px] text-faint">
                      {o.whenLabel ?? (o.estimatedDays === 0 ? 'Hoje' : `${o.estimatedDays} ${o.estimatedDays === 1 ? 'dia útil' : 'dias úteis'} · chega até ${estimatedDate(o.estimatedDays)}`)}
                    </p>
                  </div>
                  <span className="text-[13px] font-semibold text-ink">
                    {o.priceCents === 0 ? 'Grátis' : formatCurrency(o.priceCents)}
                  </span>
                </div>
              ))}
            </div>
          )}
          {shipOptions && shipOptions.length === 0 && (
            <p className="mt-2 text-[12px] text-faint">Não entregamos nesse CEP no momento.</p>
          )}
        </div>
      </div>

      {/* ── Barra fixa mobile, padrão universal de PDP de marketplace ── */}
      <div data-mobile-buybar className="bg-paper border-mist fixed inset-x-0 bottom-0 z-40 flex items-center gap-2 border-t px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(0,0,0,0.06)] min-[380px]:gap-3 sm:hidden">
        {cartError && (
          <p role="alert" className="absolute inset-x-0 bottom-full border-t border-red-200 bg-red-50 px-4 py-2 text-[12px] leading-snug text-red-700">
            {cartError}
          </p>
        )}
        {/* Largura do preço: a parcela quebra embaixo dele, sem invadir os botões. */}
        <div className="w-min shrink-0">
          <p className="font-display tabular-nums text-[1.2rem] leading-none whitespace-nowrap text-ink"><StaffPriceInsight productId={product.id}>{formatCurrency(pixTotal)}</StaffPriceInsight></p>
          <p className="mt-1 text-[10px] leading-tight font-semibold text-emerald-800">no PIX</p>
          <p className="text-[10px] leading-tight whitespace-nowrap text-faint">{formatCurrency(cardTotal)} no cartão</p>
        </div>
        {!outOfStock && (
          <button
            onClick={() => addToCart()}
            disabled={adding || buyingNow || !selectedVariant || loading}
            aria-label="Adicionar ao carrinho"
            className="border flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full border-ink px-3 text-[13px] font-semibold text-ink transition-all hover:bg-warm active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 min-[380px]:px-4"
          >
            {/* Só o ícone parecia "ir para o carrinho" ao lado do Comprar agora. */}
            {adding ? (
              <span className="spinner-dark" />
            ) : (
              <>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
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
            className="border h-11 flex-1 rounded-full border-ink text-[14px] font-semibold text-ink transition-transform duration-150 active:scale-[0.98]"
          >
            Avise-me quando chegar
          </button>
        ) : (
        <button
          onClick={() => buyNow()}
          disabled={outOfStock || adding || buyingNow || !selectedVariant || loading}
          className={[
            'flex-1 h-11 whitespace-nowrap px-3 min-[380px]:px-4 rounded-full text-[14px] font-semibold transition-[background-color,transform] duration-150',
            outOfStock || !selectedVariant
              ? 'cursor-not-allowed bg-warm text-faint'
              : 'bg-ink text-paper active:scale-[0.98]',
          ].join(' ')}
        >
          {outOfStock ? 'Fora de estoque' : buyingNow ? <span className="inline-flex items-center gap-2"><span className="spinner" />Preparando…</span> : <>Comprar<span className="hidden min-[380px]:inline"> agora</span></>}
        </button>
        )}
      </div>

      {/* ── Modal: item adicionado ── */}
      {added.mounted && createPortal(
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
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>
                </span>
                <h3 id="added-title" className="font-display text-[1.25rem] leading-none font-normal text-ink">Adicionado ao carrinho</h3>
              </div>
              {/* O que entrou: foto, variação e valor */}
              <div className="flex items-center gap-3.5 rounded-2xl bg-warm/60 p-3">
                <span className="relative h-[70px] w-14 shrink-0 overflow-hidden rounded-xl bg-warm">
                  {product.images[0] && <Image src={product.images[0]} alt="" fill sizes="56px" className="object-cover" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-[13.5px] leading-snug font-medium text-ink">{product.name}</p>
                  {selectedVariant && (
                    <p className="mt-0.5 truncate text-[12px] text-mid">{SIZE_LABEL[selectedVariant.size] ?? selectedVariant.size}{selectedVariant.colorName ? ` · ${selectedVariant.colorName}` : ''}</p>
                  )}
                  <p className="tabular-nums mt-1 text-[12.5px] text-ink">{addedQty} × {formatCurrency(product.price)}</p>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2 px-6 pb-6">
              <button
                type="button"
                autoFocus
                onClick={() => { startNavigation('/carrinho'); router.push('/carrinho'); }}
                className="border h-12 w-full rounded-full border-ink bg-ink text-[14px] font-semibold text-paper transition-[background-color,border-color,transform] duration-150 hover:border-clay hover:bg-clay active:scale-[0.98]"
              >
                Ver carrinho{cartCount > 0 ? ` (${cartCount} ${cartCount === 1 ? 'item' : 'itens'})` : ''}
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
        </div>
      , document.body)}
    </>
  );
}

function PixIcon({ className = '' }: { className?: string }) {
  return <svg width="14" height="14" viewBox="0 0 512 512" className={`shrink-0 fill-[#32BCAD] ${className}`} aria-hidden="true"><path d="M242.4 292.5C247.8 287.1 257.1 287.1 262.5 292.5L339.5 369.5C353.7 383.7 372.6 391.5 392.6 391.5H407.7L310.6 488.6C280.3 518.1 231.1 518.1 200.8 488.6L103.3 391.2H112.6C132.6 391.2 151.5 383.4 165.7 369.2L242.4 292.5zM262.5 218.9C256.1 224.4 247.9 224.5 242.4 218.9L165.7 142.2C151.5 127.1 132.6 120.2 112.6 120.2H103.3L200.7 22.76C231.1-7.586 280.3-7.586 310.6 22.76L407.8 119.9H392.6C372.6 119.9 353.7 127.7 339.5 141.9L262.5 218.9zM112.6 142.7C126.4 142.7 139.1 148.3 149.7 158.1L226.4 234.8C233.6 241.1 243 245.6 252.5 245.6C261.9 245.6 271.3 241.1 278.5 234.8L355.5 157.8C365.3 148.1 378.8 142.5 392.6 142.5H430.3L488.6 200.8C518.9 231.1 518.9 280.3 488.6 310.6L430.3 368.9H392.6C378.8 368.9 365.3 363.3 355.5 353.5L278.5 276.5C264.6 262.6 240.3 262.6 226.4 276.6L149.7 353.2C139.1 363 126.4 368.6 112.6 368.6H80.78L22.76 310.6C-7.586 280.3-7.586 231.1 22.76 200.8L80.78 142.7H112.6z"/></svg>;
}
