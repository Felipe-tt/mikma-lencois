import type { CartItem } from '@/types';

/**
 * Quanto dá para levar desta linha: o estoque do item e, com fronha trocada,
 * quantas unidades as fronhas disponíveis cobrem. undefined = ainda sem dado.
 * Meio par de fronha (sobra da troca no solteiro) não conta.
 */
export function lineAvailable(item: CartItem, stockMap: Record<string, number>): number | undefined {
  const own = stockMap[item.sku] !== undefined ? Math.floor(stockMap[item.sku]) : undefined;
  if (!item.swapSku || stockMap[item.swapSku] === undefined) return own;
  const bySwap = Math.floor(stockMap[item.swapSku] / (item.swapQtyPerUnit ?? 1));
  return own === undefined ? bySwap : Math.min(own, bySwap);
}
