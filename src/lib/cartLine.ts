import type { CartItem } from '@/types';

type StockUse = Pick<CartItem, 'sku' | 'quantity' | 'swapSku' | 'swapQtyPerUnit'>;

/**
 * Unidades de um SKU que as linhas levam: como item e como fronha trocada
 * (mesma conta de expandStockLines, que o checkout usa para reservar).
 */
export function unitsOfSku(items: StockUse[], sku: string): number {
  return items.reduce(
    (n, i) => n + (i.sku === sku ? i.quantity : 0) + (i.swapSku === sku ? i.quantity * (i.swapQtyPerUnit ?? 1) : 0),
    0,
  );
}

/**
 * Quanto dá para levar desta linha: o estoque do item e, com fronha trocada,
 * quantas unidades as fronhas disponíveis cobrem. undefined = ainda sem dado.
 * Meio par de fronha (sobra da troca no solteiro) não conta. Com `items`, o
 * que as outras linhas já levam do mesmo SKU sai do estoque: o mesmo jogo
 * com e sem fronha trocada (ou a fronha avulsa e a da troca) passava linha
 * a linha e só travava no checkout, que soma tudo.
 */
export function lineAvailable(
  item: CartItem,
  stockMap: Record<string, number>,
  items: StockUse[] = [],
): number | undefined {
  const others = items.filter(i => i !== item);
  const free = (sku: string) => Math.max(0, stockMap[sku] - unitsOfSku(others, sku));
  const own = stockMap[item.sku] !== undefined ? Math.floor(free(item.sku)) : undefined;
  if (!item.swapSku || stockMap[item.swapSku] === undefined) return own;
  const bySwap = Math.floor(free(item.swapSku) / (item.swapQtyPerUnit ?? 1));
  return own === undefined ? bySwap : Math.min(own, bySwap);
}
