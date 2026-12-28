import { trackAddToCart } from '@/lib/content/analytics';
import { loadFirestore } from '@/lib/firebase/lazyDb';
import type { CartItem, Product, ProductVariant } from '@/types';

/**
 * Põe uma linha no carrinho de quem está logado (ou convidado), sem passar
 * do estoque. Usado pela compra na página do produto e pelo "Adicionar ao
 * carrinho" dos favoritos. Devolve quantas unidades entraram de fato (0 se
 * já estava no limite do estoque).
 */
export async function addCartLine({
  uid,
  product,
  variant,
  qty,
  stock,
  note,
  swap,
}: {
  uid: string;
  product: Pick<Product, 'id' | 'name' | 'price' | 'images'>;
  variant: ProductVariant;
  qty: number;
  stock: number;
  note?: string;
  swap?: Pick<CartItem, 'swapSku' | 'swapQtyPerUnit' | 'swapImage'>;
}): Promise<number> {
  const sku = `${product.id}_${variant.id}`;
  // Uma escolha de fronha diferente vira uma linha separada no carrinho,
  // mesmo pro mesmo produto/variante — combinar quantidade ali juntaria
  // pedidos com trocas diferentes numa linha só, perdendo a informação.
  const lineKey = note ? `${sku}::${note}` : sku;
  const { db, doc, runTransaction, serverTimestamp } = await loadFirestore();
  const cartRef = doc(db, 'carts', uid);
  // Transação: ler e gravar o carrinho em dois passos soltos apagava o que
  // outra aba ou quem monta junto pôs entre a leitura e a gravação.
  const delta = await runTransaction(db, async tx => {
    const cartSnap = await tx.get(cartRef);
    const existingItems: CartItem[] = cartSnap.exists() ? (cartSnap.data().items ?? []) : [];
    const existing = existingItems.find(i => (i.note ? `${i.sku}::${i.note}` : i.sku) === lineKey);
    const newQty = Math.min(stock, (existing?.quantity ?? 0) + qty);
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
      ...(swap?.swapSku && swap.swapQtyPerUnit
        ? {
            swapSku: swap.swapSku,
            swapQtyPerUnit: swap.swapQtyPerUnit,
            ...(swap.swapImage ? { swapImage: swap.swapImage } : {}),
          }
        : {}),
    };

    const updatedItems = existing
      ? existingItems.map(i => ((i.note ? `${i.sku}::${i.note}` : i.sku) === lineKey ? newItem : i))
      : [...existingItems, newItem];

    tx.set(cartRef, { userId: uid, items: updatedItems, updatedAt: serverTimestamp() }, { merge: true });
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
