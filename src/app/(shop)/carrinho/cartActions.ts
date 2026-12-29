import { doc, updateDoc } from 'firebase/firestore';

import { lineAvailable } from '@/lib/cart/cartLine';
import { newTapId, tapSaved } from '@/lib/cart/cartTap';
import { lineKey as cartLineKey, swapFieldsFrom, withSwappedLine } from '@/lib/cart/sharedCart';
import { db } from '@/lib/firebase/db';
import { callApi } from '@/lib/platform/callApi';
import type { CartItem } from '@/types';

import { cartItemKey, changeCart, shareLog } from './cartHelpers';
import type { CartState } from './cartState';
import type { CartTotals } from './cartTotals';

// Remover e desfazer, mudar a quantidade, trocar a fronha e o cupom.
export function useCartActions({
  user,
  cart,
  stockMap,
  productMap,
  fronhas,
  setSwapping,
  couponCode,
  setCouponCode,
  setCouponApplied,
  setCouponError,
  setCouponLoading,
  setRemoving,
  setQtyOverride,
  setItemError,
  lastRemoved,
  setLastRemoved,
  focusAfterRemoveRef,
  subtotal,
}: CartState & CartTotals) {
  async function removeItem(sku: string, note?: string) {
    if (!user || !cart) return;
    setRemoving(note ? `${sku}::${note}` : sku);
    setItemError('');
    const index = cart.items.findIndex(i => i.sku === sku && i.note === note);
    try {
      focusAfterRemoveRef.current = index;
      const gone = cart.items[index];
      await changeCart(user.uid, c => ({
        items: (c.items ?? []).filter(i => !(i.sku === sku && i.note === note)),
        ...shareLog(c.share, gone ? `tirou ${gone.productName}` : ''),
      }));
      if (index >= 0) setLastRemoved({ item: cart.items[index], index });
    } catch {
      focusAfterRemoveRef.current = null;
      setItemError('Não foi possível remover o item. Verifique sua conexão e tente de novo.');
    } finally {
      setRemoving(null);
    }
  }
  async function undoRemove() {
    if (!user || !lastRemoved) return;
    const { item, index } = lastRemoved;
    setLastRemoved(null);
    try {
      await changeCart(user.uid, c => {
        const current = c.items ?? [];
        // Já voltou por outro caminho (outra aba): não duplica.
        if (current.some(i => i.sku === item.sku && i.note === item.note)) return null;
        const next = [...current];
        next.splice(Math.min(index, next.length), 0, item);
        return { items: next, ...shareLog(c.share, `devolveu ${item.productName}`) };
      });
    } catch {
      setItemError('Não foi possível devolver o item. Adicione de novo pela página do produto.');
    }
  }

  // + e − somam sobre o que está gravado: dois toques rápidos, antes de a
  // tela atualizar, mandavam a mesma quantidade e valiam um só.
  async function stepQty(item: CartItem, delta: 1 | -1) {
    if (!user || !cart) return;
    if (delta < 0 && item.quantity <= 1) {
      await removeItem(item.sku, item.note);
      return;
    }
    setItemError('');
    const key = cartItemKey(item);
    // `item` já vem com a quantidade da tela (com os toques ainda gravando).
    setQtyOverride(o => ({ ...o, [key]: item.quantity + delta }));
    let changed = false;
    const undo = () => setQtyOverride(o => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key)));
    const tapId = newTapId();
    try {
      await changeCart(user.uid, c => {
        // Repetição da transação depois de a gravação entrar (ver lib/cart/cartTap).
        changed = tapSaved(c, tapId);
        if (changed) return null;
        const items = c.items ?? [];
        const current = items.find(i => i.sku === item.sku && i.note === item.note);
        if (!current) return null;
        const qty = current.quantity + delta;
        // Um toque a mais no − não tira o item (para tirar, o toque é no 1).
        if (qty < 1 || (delta > 0 && qty > (lineAvailable(current, stockMap, items) ?? 99))) return null;
        changed = true;
        return {
          items: items.map(i => (i === current ? { ...i, quantity: qty } : i)),
          tap: { id: tapId },
          ...shareLog(c.share, `mudou a quantidade de ${current.productName}`),
        };
      });
      // Nada gravado (estoque, outra aba): volta para o que está salvo.
      if (!changed) undo();
    } catch {
      undo();
      setItemError('Não foi possível atualizar a quantidade. Verifique sua conexão e tente de novo.');
    }
  }

  async function swapPillowcase(item: CartItem, swapSku: string | null) {
    if (!user) return;
    const main = productMap[item.productId];
    const pillowcase = swapSku
      ? fronhas.find(f => (f.variants ?? []).some(v => `${f.id}_${v.id}` === swapSku))
      : undefined;
    if (!main || (swapSku && !pillowcase)) return;
    const swap = swapSku && pillowcase ? swapFieldsFrom(main, pillowcase, swapSku) : null;
    const key = cartLineKey(item);
    setSwapping(key);
    setItemError('');
    try {
      await changeCart(user.uid, c => {
        const items = c.items ?? [];
        const current = items.find(i => cartLineKey(i) === key);
        if (!current) return null;
        return {
          items: withSwappedLine(items, current, swap),
          ...shareLog(
            c.share,
            swap ? `trocou a fronha de ${current.productName}` : `voltou a fronha padrão de ${current.productName}`,
          ),
        };
      });
    } catch {
      setItemError('Não foi possível trocar a fronha. Verifique sua conexão e tente de novo.');
    } finally {
      setSwapping(null);
    }
  }

  async function applyCoupon() {
    if (!couponCode.trim() || !user) return;
    setCouponLoading(true);
    setCouponError('');
    try {
      const { res, data } = await callApi<{ discountCents: number }>('/api/checkout/validate-coupon', {
        method: 'POST',
        body: { code: couponCode.trim(), orderCents: subtotal },
      });
      if (!res.ok) {
        setCouponError(data.error ?? 'Cupom inválido.');
        return;
      }
      const discountCents = data.discountCents ?? 0;
      setCouponApplied({ code: couponCode.toUpperCase().trim(), discount: discountCents });
      // Persiste no carrinho para o checkout e backend lerem
      await updateDoc(doc(db, 'carts', user.uid), { couponCode: couponCode.toUpperCase().trim() });
    } catch {
      setCouponError('Erro ao verificar cupom. Tente novamente.');
    } finally {
      setCouponLoading(false);
    }
  }

  async function removeCoupon() {
    if (!user) return;
    setCouponApplied(null);
    setCouponCode('');
    await updateDoc(doc(db, 'carts', user.uid), { couponCode: null }).catch(() =>
      setCouponError('Não foi possível remover o cupom. Verifique sua conexão e tente de novo.'),
    );
  }
  return { removeItem, undoRemove, stepQty, swapFronha: swapPillowcase, applyCoupon, removeCoupon };
}

export type CartActions = ReturnType<typeof useCartActions>;
