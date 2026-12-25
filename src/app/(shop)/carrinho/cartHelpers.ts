import { doc, runTransaction } from 'firebase/firestore';

import { LOG_MAX } from '@/lib/cart/constants';
import { db } from '@/lib/firebase/db';
import type { Cart, CartItem } from '@/types';

/** Linha do carrinho: o mesmo SKU com recados diferentes são linhas diferentes. */
export function cartItemKey(i: CartItem) {
  return i.note ? `${i.sku}::${i.note}` : i.sku;
}

// Com o "Montar junto" ligado, o que o dono muda também entra no
// histórico que as outras pessoas veem.
/**
 * Muda o carrinho a partir do que está gravado agora, numa transação. Gravar
 * a lista da tela sobrescrevia o que outra aba ou quem monta junto tinha
 * acabado de pôr. `change` devolve null quando não há nada a gravar.
 */
export async function changeCart(uid: string, change: (cart: Cart) => Record<string, unknown> | null) {
  const ref = doc(db, 'carts', uid);
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const update = change(snap.data() as Cart);
    if (update) tx.update(ref, update);
  });
}

export function shareLog(share: Cart['share'], text: string) {
  if (!share || !text) return {};
  const entry = { by: share.ownerName || 'Dono', text, at: Date.now() };
  return { 'share.log': [...(share.log ?? []), entry].slice(-LOG_MAX), 'share.lastEdit': entry };
}
