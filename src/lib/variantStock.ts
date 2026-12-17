import type { InventoryItem, ProductVariant } from '@/types';

type StockRow = Pick<InventoryItem, 'sku' | 'quantity' | 'reserved'>;

/**
 * Peças inteiras livres de uma variação (estoque menos reservado). Sem
 * linha de estoque conta como esgotada. Meio par de fronha (sobra de troca
 * no solteiro) não conta: não dá para vender sozinho.
 */
export function variantStock(productId: string, variantId: string, inventory: StockRow[]): number {
  const inv = inventory.find(i => i.sku === `${productId}_${variantId}`);
  if (!inv) return 0;
  return Math.max(0, Math.floor(inv.quantity - inv.reserved));
}

/**
 * Variações para o "avise-me". Só quando a variação escolhida está
 * esgotada de fato: no jogo de cama o limite pode vir da fronha trocada,
 * e aí a variação tem estoque e não há o que avisar (antes o aviso
 * aparecia e saía inscrito na variação que tinha estoque).
 */
export function restockVariants<V extends Pick<ProductVariant, 'id'>>(
  productId: string, variants: V[], inventory: StockRow[], selectedId: string | null | undefined,
): V[] {
  const selected = variants.find(v => v.id === selectedId);
  if (!selected || variantStock(productId, selected.id, inventory) > 0) return [];
  return variants.filter(v => variantStock(productId, v.id, inventory) === 0);
}
