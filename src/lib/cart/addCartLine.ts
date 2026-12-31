import { addToCartLine, newTapId } from '@/lib/cart/cartTap';
import { trackAddToCart } from '@/lib/content/analytics';
import { loadFirestore } from '@/lib/firebase/lazyDb';
import type { Cart, CartItem, Product, ProductVariant } from '@/types';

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
  upTo,
}: {
  uid: string;
  product: Pick<Product, 'id' | 'name' | 'price' | 'images'>;
  variant: ProductVariant;
  qty: number;
  stock: number;
  note?: string;
  swap?: Pick<CartItem, 'swapSku' | 'swapQtyPerUnit' | 'swapImage'>;
  /** Completa até `qty` em vez de somar. */
  upTo?: boolean;
}): Promise<number> {
  const sku = `${product.id}_${variant.id}`;
  // Uma escolha de fronha diferente vira uma linha separada no carrinho,
  // mesmo pro mesmo produto/variante — combinar quantidade ali juntaria
  // pedidos com trocas diferentes numa linha só, perdendo a informação.
  const line: Omit<CartItem, 'quantity'> = {
    productId: product.id,
    productName: product.name,
    sku,
    variant,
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
  const { db, doc, runTransaction, serverTimestamp } = await loadFirestore();
  const cartRef = doc(db, 'carts', uid);
  // Transação: ler e gravar o carrinho em dois passos soltos apagava o que
  // outra aba ou quem monta junto pôs entre a leitura e a gravação. A
  // marca do toque impede que a repetição da transação some duas vezes
  // (ver lib/cart/cartTap).
  const tapId = newTapId();
  const delta = await runTransaction(db, async tx => {
    const cartSnap = await tx.get(cartRef);
    const saved = cartSnap.exists() ? (cartSnap.data() as Partial<Cart>) : undefined;
    const { added, items } = addToCartLine(saved, line, qty, stock, tapId, upTo);
    if (items) {
      tx.set(cartRef, { userId: uid, items, tap: { id: tapId, added }, updatedAt: serverTimestamp() }, { merge: true });
    }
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
