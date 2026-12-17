import { revalidateTag } from 'next/cache';
import { orderStockLines } from '@/lib/orderStockLines';

const ID = /^[A-Za-z0-9_-]{1,80}$/;

/**
 * Limpa o cache da página dos produtos cujo estoque mudou (tag
 * `produto-<id>`, ver getProductPage). Sem isso a página seguia mostrando
 * "Em estoque" ou a contagem antiga por até 5 min depois de uma venda,
 * reserva ou ajuste. Só a página do produto: a home e o catálogo ficam com
 * o cache deles.
 *
 * Chamar DEPOIS da transação confirmada, nunca dentro dela. Best-effort:
 * fora de uma rota (teste, script, render) o Next lança e o erro é
 * ignorado; a página atualiza sozinha no fim do cache.
 */
export function revalidarEstoque(productIds: Iterable<string | null | undefined>): void {
  for (const id of new Set(productIds)) {
    if (typeof id !== 'string' || !ID.test(id)) continue;
    try { revalidateTag(`produto-${id}`, { expire: 0 }); } catch { /* best-effort */ }
  }
}

/** revalidarEstoque dos produtos de um pedido (inclui a fronha trocada). */
export function revalidarEstoqueDoPedido(items: unknown): void {
  try { revalidarEstoque(orderStockLines(items).map(l => l.productId)); } catch { /* best-effort */ }
}
