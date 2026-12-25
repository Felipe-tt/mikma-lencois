import { doc, updateDoc } from 'firebase/firestore';
import { useEffect } from 'react';

import { lineAvailable } from '@/lib/cart/cartLine';
import { db } from '@/lib/firebase/db';
import { callApi } from '@/lib/platform/callApi';

import type { CartState } from './cartState';

// Item indisponível e revalidação do cupom gravado.
export function useCartCoupon({ user, cart, stockMap, activeMap, setCouponApplied, setCouponError }: CartState) {
  const hasUnavailableItem = (cart?.items ?? []).some(item => {
    const avail = lineAvailable(item, stockMap, cart?.items);
    return activeMap[item.productId] === false || (avail !== undefined && avail < item.quantity);
  });

  const subtotalForCoupon = (cart?.items ?? []).reduce((a, i) => a + i.unitPrice * i.quantity, 0);

  // Cupom gravado no carrinho: o servidor usa no pagamento, então a tela
  // mostra o desconto também, e recalcula quando o subtotal muda (antes o
  // desconto ficava o da hora em que foi aplicado, mesmo tirando itens).
  useEffect(() => {
    const saved = cart?.couponCode;
    if (!user || !saved || subtotalForCoupon <= 0) return;
    let cancelled = false;
    // Espera os cliques de quantidade pararem: cada consulta conta no limite
    // de tentativas de cupom da conta.
    const timer = setTimeout(() => {
      callApi<{ discountCents: number }>('/api/checkout/validate-coupon', {
        method: 'POST',
        body: { code: saved, orderCents: subtotalForCoupon },
      })
        .then(({ res, data }) => {
          if (cancelled) return;
          if (res.ok) setCouponApplied({ code: saved, discount: data.discountCents ?? 0 });
          else if (res.status === 400 || res.status === 404) {
            // Cupom deixou de valer (expirou, esgotou): tira do carrinho e avisa.
            // Limite de tentativas ou falha do servidor não dizem nada do cupom.
            setCouponError(data.error ?? `O cupom ${saved} não é mais válido.`);
            setCouponApplied(null);
            updateDoc(doc(db, 'carts', user.uid), { couponCode: null }).catch(() => {});
          }
        })
        .catch(() => {});
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cart?.couponCode, user, subtotalForCoupon, setCouponApplied, setCouponError]);

  return { hasUnavailableItem, subtotalForCoupon };
}

export type CartCoupon = ReturnType<typeof useCartCoupon>;
