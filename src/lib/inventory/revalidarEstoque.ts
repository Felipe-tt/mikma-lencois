import 'server-only';

import { revalidateTag } from 'next/cache';
import { after } from 'next/server';

import { orderStockLines } from '@/lib/inventory/orderStockLines';

const ID = /^[A-Za-z0-9_-]{1,80}$/;

/**
 * Limpa o cache da página dos produtos cujo estoque mudou (tag
 * `produto-<id>`, ver getProductPage). Sem isso a página seguia mostrando
 * "Em estoque" ou a contagem antiga por até 5 min depois de uma venda,
 * reserva ou ajuste.
 *
 * Depois da resposta, confere também o catálogo para máquinas (feed do
 * Google, catalogo.json, llms.txt), o único lugar fora da página do produto
 * que mostra disponibilidade: só limpa quando uma variação esgotou ou voltou
 * ao estoque, não a cada unidade vendida (ver conferirVitrine). A home e o
 * catálogo da loja não mostram estoque e ficam com o cache deles.
 *
 * Chamar DEPOIS da transação confirmada, nunca dentro dela. Best-effort:
 * fora de uma rota (teste, script, render) o Next lança e o erro é
 * ignorado; a página atualiza sozinha no fim do cache.
 */
export function revalidateStock(productIds: Iterable<string | null | undefined>): void {
  const ids: string[] = [];
  for (const id of new Set(productIds)) {
    if (typeof id !== 'string' || !ID.test(id)) continue;
    ids.push(id);
    try {
      revalidateTag(`produto-${id}`, { expire: 0 });
    } catch {
      /* best-effort */
    }
  }
  if (ids.length === 0) return;
  try {
    after(() =>
      checkStorefront(ids).catch(err => console.error('[revalidarEstoque] falha ao conferir a vitrine', err)),
    );
  } catch {
    /* fora de uma rota: o catálogo vence sozinho em 10 min */
  }
}

/**
 * Compara a disponibilidade em cache no catálogo para máquinas com a do
 * banco, só nas variações destes produtos. Se alguma esgotou ou voltou,
 * limpa a tag da vitrine e devolve true. Venda que não zera não muda nada
 * no feed, então não limpa (o feed relê o estoque inteiro ao refazer).
 */
export async function checkStorefront(productIds: string[]): Promise<boolean> {
  const { getAgentCatalog, availableFromDoc, isInStock, STOREFRONT_STOCK_TAG } =
    await import('@/lib/catalog/agentCatalog');
  const { adminDb } = await import('@/lib/firebase/admin');
  const targets = new Set(productIds);
  const variants = (await getAgentCatalog()).filter(p => targets.has(p.id)).flatMap(p => p.variants);
  if (variants.length === 0) return false;
  const refs = variants.map(v => adminDb.collection('inventory').doc(v.sku));
  const snaps = await adminDb.getAll(...refs, { fieldMask: ['quantity', 'reserved'] });
  const inStockNow = new Map(snaps.map(s => [s.id, isInStock(s.exists ? availableFromDoc(s) : 0)]));
  if (variants.every(v => inStockNow.get(v.sku) === v.inStock)) return false;
  revalidateTag(STOREFRONT_STOCK_TAG, { expire: 0 });
  return true;
}

/** revalidarEstoque dos produtos de um pedido (inclui a fronha trocada). */
export function revalidateOrderStock(items: unknown): void {
  try {
    revalidateStock(orderStockLines(items).map(l => l.productId));
  } catch {
    /* best-effort */
  }
}
