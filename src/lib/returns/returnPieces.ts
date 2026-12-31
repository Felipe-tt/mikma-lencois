interface Piece {
  sku: string;
  quantity: number;
}

/**
 * Peças do pedido, uma linha por SKU. O mesmo jogo com fronhas diferentes vem
 * em duas linhas do mesmo SKU: a tela mostrava as duas presas uma na outra e
 * o servidor recusava ("Peça repetida na lista").
 */
export function groupBySku<T extends Piece>(items: T[]): T[] {
  const bySku = new Map<string, T>();
  for (const i of items) {
    const seen = bySku.get(i.sku);
    bySku.set(i.sku, seen ? { ...seen, quantity: seen.quantity + i.quantity } : { ...i });
  }
  return [...bySku.values()];
}

/**
 * Tira `quantity` peças de um SKU das linhas do pedido, pulando as que já
 * voltaram. Cada linha guarda a sua fronha, que volta para o estoque certo.
 */
export function takePieces<T extends Piece>(items: T[], sku: string, quantity: number, alreadyReturned: number): T[] {
  let skip = alreadyReturned;
  let left = quantity;
  const taken: T[] = [];
  for (const i of items) {
    if (i.sku !== sku) continue;
    const available = Math.max(0, i.quantity - skip);
    skip = Math.max(0, skip - i.quantity);
    const n = Math.min(available, left);
    if (n > 0) taken.push({ ...i, quantity: n });
    left -= n;
  }
  return taken;
}
