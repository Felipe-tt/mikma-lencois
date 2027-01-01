import { useRouter } from 'next/navigation';
import { useState, useRef, useSyncExternalStore } from 'react';

import { lineForSize } from '@/components/product/SizeMeasures';
import { useAuth } from '@/components/providers/AuthContext';
import { useAuthModal } from '@/components/providers/AuthModalContext';
import { readTypedCep } from '@/lib/cart/cartCep';
import { formatColorName } from '@/lib/catalog/colorNameMatch';
import { SIZE_LABEL } from '@/lib/catalog/productOptions';
import { useBuyNowChoice } from '@/lib/hooks/useBuyNowChoice';
import { useCartCount } from '@/lib/hooks/useCartCount';
import { getStockUrgency } from '@/lib/inventory/stockUrgency';
import { defaultVariantId, restockVariants, variantStock } from '@/lib/inventory/variantStock';
import type { ProductVariant } from '@/types';

import { type Props, type ShipOption, noSubscribe } from './buyBoxShared';

const readLinkedVariant = () => new URLSearchParams(window.location.search).get('opcao');

// Variação escolhida, quantidade, estoque, aviso de adicionado e o CEP do frete.
export function useBuyState({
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
  // Voltou do "Comprar agora": vale o que tinha escolhido, até mexer.
  const saved = useBuyNowChoice(product.id);
  const savedVariant = product.variants.find(
    v => v.id === saved?.variantId && variantStock(product.id, v.id, inventory) > 0,
  );
  // Link do e-mail "Voltou ao estoque": abre na cor que a pessoa pediu.
  const linkedId = useSyncExternalStore(noSubscribe, readLinkedVariant, () => null);
  const linkedVariant = product.variants.find(v => v.id === linkedId && variantStock(product.id, v.id, inventory) > 0);
  const [pickedVariantId, setPickedVariantId] = useState<string | null>(null);
  const selectedVariantId =
    pickedVariantId ??
    linkedVariant?.id ??
    savedVariant?.id ??
    defaultVariantId(product.id, product.variants, inventory);
  const [addedQty, setAddedQty] = useState(0);
  // Contagem do carrinho antes e depois do último "Adicionar": o aviso abre
  // assim que a gravação termina, mas o número do carrinho só chega depois
  // (pelo listener) e o "Ver carrinho (N itens)" piscava o valor antigo.
  const [addedCount, setAddedCount] = useState<{ before: number; after: number } | null>(null);
  const [pickedQty, setPickedQty] = useState<number | null>(null);
  const qtyState = pickedQty ?? (savedVariant?.id === selectedVariantId ? saved?.qty : undefined) ?? 1;
  const [adding, setAdding] = useState(false);
  const [buyingNow, setBuyingNow] = useState(false);
  const [addedOpen, setAddedOpen] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);
  // Trocou a cor, a fronha ou a quantidade: o "acabou de esgotar" era da escolha anterior.
  const [errorSwap, setErrorSwap] = useState(swapSku);
  if (errorSwap !== swapSku) {
    setErrorSwap(swapSku);
    setCartError(null);
  }
  const setSelectedVariantId = (id: string | null) => {
    setPickedVariantId(id);
    setCartError(null);
  };
  const setQty = (n: number | null) => {
    setPickedQty(n);
    setCartError(null);
  };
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
  const quotedCepRef = useRef('');
  // Quantidade da última cotação e número do pedido de cotação: mudar a
  // quantidade depois de cotar refaz o cálculo, e a resposta de uma cotação
  // antiga que chega atrasada não sobrescreve a nova.
  const quotedQtyRef = useRef(0);
  const shipSeqRef = useRef(0);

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

  return {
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
    packageLines,
    packageNote,
    user,
    loading,
    startGuest,
    router,
    selectedVariantId,
    setSelectedVariantId,
    addedQty,
    setAddedQty,
    addedCount,
    setAddedCount,
    qtyState,
    setQty,
    adding,
    setAdding,
    buyingNow,
    setBuyingNow,
    addedOpen,
    setAddedOpen,
    cartError,
    setCartError,
    requireAuth,
    cartCount,
    addedPanelRef,
    cep,
    setCep,
    shipLoading,
    setShipLoading,
    shipOptions,
    setShipOptions,
    shipError,
    setShipError,
    quotedCepRef,
    quotedQtyRef,
    shipSeqRef,
    savedCep,
    cepTouched,
    setCepTouched,
    cepValue,
    selectedVariant,
    sizesVary,
    colorsVary,
    sizeMatters,
    variantLabel,
    addedLabel,
    packageLine,
    getStock,
    availableStock,
    outOfStock,
    alertVariants,
    canAlert,
    urgency,
    qty,
  };
}

export type BuyState = ReturnType<typeof useBuyState>;
