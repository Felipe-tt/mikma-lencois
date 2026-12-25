import 'server-only';

import { adminDb } from '@/lib/firebase/admin';
import { COLLECTIONS } from '@/lib/platform/collections';
import { MAX_CART_ITEM_QUANTITY, MAX_CART_LINES } from '@/lib/platform/security';
import type { CartItem } from '@/types';

/** Carrinho guardado da conta: carts/{uid}. */
export const cartDoc = (uid: string) => adminDb.collection(COLLECTIONS.carts).doc(uid);

/**
 * Passa o carrinho do convidado para a conta, somando os itens (mesmo SKU
 * e mesma observação viram uma linha só). A soma não passa do estoque livre
 * (nem do teto do carrinho, senão o checkout recusava o carrinho inteiro
 * como inválido). Se o estoque já não cobre nem uma das duas linhas, fica a
 * maior: o carrinho avisa.
 */
export async function mergeGuestCart(guestUid: string, accountUid: string) {
  const guestCartRef = cartDoc(guestUid);
  const accountCartRef = cartDoc(accountUid);
  await adminDb.runTransaction(async tx => {
    const [g, a] = await Promise.all([tx.get(guestCartRef), tx.get(accountCartRef)]);
    const guestItems = (g.data()?.items ?? []) as CartItem[];
    if (guestItems.length === 0) return;
    const items = [...((a.data()?.items ?? []) as CartItem[])];
    const qty = (n: unknown) => (typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0);
    const summed = new Map<CartItem, { before: number; guest: number }>();
    for (const it of guestItems) {
      const same = items.find(
        x => x.sku === it.sku && (x.note ?? '') === (it.note ?? '') && (x.swapSku ?? '') === (it.swapSku ?? ''),
      );
      if (!same) {
        items.push(it);
        continue;
      }
      const s = summed.get(same) ?? { before: qty(same.quantity), guest: 0 };
      summed.set(same, { before: s.before, guest: s.guest + qty(it.quantity) });
    }
    const skus = [
      ...new Set(
        [...summed.keys()].map(line => line.sku).filter(sku => typeof sku === 'string' && sku && !sku.includes('/')),
      ),
    ];
    const invSnaps = await Promise.all(skus.map(sku => tx.get(adminDb.collection(COLLECTIONS.inventory).doc(sku))));
    const free = new Map(
      invSnaps.map((snap, i) => {
        const inv = snap.data();
        return [skus[i], inv ? Math.max(0, (inv.quantity ?? 0) - (inv.reserved ?? 0)) : 0] as const;
      }),
    );
    for (const [line, { before, guest }] of summed) {
      const sum = Math.min(before + guest, free.get(line.sku) ?? 0);
      line.quantity = Math.min(MAX_CART_ITEM_QUANTITY, Math.max(1, sum, before, guest));
    }
    tx.set(
      accountCartRef,
      { userId: accountUid, items: items.slice(0, MAX_CART_LINES), updatedAt: new Date().toISOString() },
      { merge: true },
    );
    tx.delete(guestCartRef);
  });
}
