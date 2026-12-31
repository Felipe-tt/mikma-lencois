import type { CartItem } from '@/types';

/**
 * Marca do último toque que mudou o carrinho ("Adicionar", + e −), gravada
 * junto com a mudança. O Firestore roda a transação de novo quando a
 * resposta da gravação se perde no caminho (internet do celular caindo, o
 * servidor demorando): a gravação já tinha entrado, e a repetição somava
 * outra vez sobre ela. Um toque em "Adicionar" punha 2 peças no carrinho.
 * Com a marca, a repetição vê que o toque já foi gravado e não soma de novo.
 */
export interface CartTap {
  id: string;
  /** Unidades que o "Adicionar" pôs (para a repetição responder o mesmo). */
  added?: number;
}

/** Id de um toque. */
export function newTapId(random: (n: number) => Uint8Array = n => crypto.getRandomValues(new Uint8Array(n))): string {
  return Array.from(random(12), b => (b % 36).toString(36)).join('');
}

/** O toque já está gravado (por uma tentativa anterior da mesma transação). */
export function tapSaved(cart: { tap?: CartTap | null } | undefined, tapId: string): boolean {
  return cart?.tap?.id === tapId;
}

const keyOf = (i: Pick<CartItem, 'sku' | 'note'>) => (i.note ? `${i.sku}::${i.note}` : i.sku);

/**
 * "Adicionar" sobre o carrinho gravado agora: soma `amount` à linha do
 * mesmo SKU e recado (ou cria a linha), até `stock`. Devolve quantas
 * unidades entraram e a lista nova; sem `items`, não há nada a gravar.
 */
export function addToCartLine(
  saved: { items?: CartItem[]; tap?: CartTap | null } | undefined,
  line: Omit<CartItem, 'quantity'>,
  amount: number,
  stock: number,
  tapId: string,
  /** Completa até `amount` em vez de somar (o mesmo "Comprar agora" tocado de novo). */
  upTo = false,
): { added: number; items?: CartItem[] } {
  if (tapSaved(saved, tapId)) return { added: saved?.tap?.added ?? 0 };
  const items = saved?.items ?? [];
  const existing = items.find(i => keyOf(i) === keyOf(line));
  const had = existing?.quantity ?? 0;
  const quantity = Math.min(stock, upTo ? Math.max(had, amount) : had + amount);
  const added = quantity - had;
  if (added <= 0) return { added: 0 };
  const next: CartItem = { ...line, quantity };
  return {
    added,
    items: existing ? items.map(i => (i === existing ? next : i)) : [...items, next],
  };
}
