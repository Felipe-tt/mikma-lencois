import 'server-only';

import type { Firestore } from 'firebase-admin/firestore';

/**
 * O `inventory.history` só cresce (arrayUnion a cada venda, entrada e
 * cancelamento). Um documento do Firestore tem teto de 1 MB: um item que
 * vende todo dia chegaria lá, e daí toda gravação nele falharia, inclusive
 * a baixa de estoque do pagamento confirmado. Além disso o painel baixa o
 * histórico inteiro de todos os itens a cada abertura.
 *
 * A rotina diária deixa só as últimas KEEP entradas no item e move as mais
 * antigas, sem apagar nada, para `inventoryHistory` (só o servidor lê).
 */
export const KEEP = 400;
/** Entradas por documento de arquivo: bem abaixo de 1 MB. */
const CHUNK = 1000;

/** Divide o histórico em [antigas para arquivar, recentes que ficam]. */
export function splitHistory<T>(history: readonly T[], keep = KEEP): [T[], T[]] {
  if (history.length <= keep) return [[], [...history]];
  const cut = history.length - keep;
  return [history.slice(0, cut), history.slice(cut)];
}

export function chunks<T>(list: readonly T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Quantas entradas foram arquivadas nesta rodada. */
export async function archiveInventoryHistory(db: Firestore, now = new Date()): Promise<number> {
  const items = await db.collection('inventory').select('history').get();
  let moved = 0;
  for (const item of items.docs) {
    const size = (item.get('history') as unknown[] | undefined)?.length ?? 0;
    if (size <= KEEP) continue;
    // Transação: uma venda gravada entre a leitura e a escrita não se perde.
    moved += await db.runTransaction(async tx => {
      const fresh = await tx.get(item.ref);
      const history = (fresh.get('history') as unknown[] | undefined) ?? [];
      const [old, recent] = splitHistory(history);
      if (!old.length) return 0;
      chunks(old).forEach((entries, i) => {
        tx.set(db.collection('inventoryHistory').doc(`${item.id}_${now.getTime()}_${i}`), {
          itemId: item.id,
          entries,
          archivedAt: now.toISOString(),
        });
      });
      tx.update(item.ref, { history: recent });
      return old.length;
    });
  }
  return moved;
}
