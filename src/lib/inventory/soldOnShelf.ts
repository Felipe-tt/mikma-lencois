import { collection, getDocsFromServer, query, where } from 'firebase/firestore';

import { db } from '@/lib/firebase/db';
import { expandStockLines } from '@/lib/inventory/orderStockLines';

/**
 * Peças de pedidos pagos ou em separação, por SKU: ainda estão na prateleira,
 * mas já saíram do estoque do site (são descontadas no pagamento). Quem conta
 * na mão conta essas peças junto, então elas são descontadas do número
 * contado: antes iam direto para o estoque e o site vendia de novo o que já
 * estava vendido. Lido do servidor: sem sinal, a cópia do aparelho respondia vazia ou
 * velha, e a contagem entrava sem o desconto.
 */
export async function loadSoldOnShelf(): Promise<Record<string, number>> {
  const snap = await getDocsFromServer(query(collection(db, 'orders'), where('status', 'in', ['paid', 'preparing'])));
  const out: Record<string, number> = {};
  for (const d of snap.docs) {
    const lines = expandStockLines((d.data().items ?? []) as Parameters<typeof expandStockLines>[0]);
    for (const line of lines) out[line.sku] = (out[line.sku] ?? 0) + line.quantity;
  }
  return out;
}
