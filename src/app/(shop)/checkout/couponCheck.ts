import { useEffect } from 'react';

import type { CheckoutState } from './checkoutState';
import type { CheckoutTotals } from './checkoutTotals';

// Revalida o cupom do carrinho para mostrar o desconto real.
export function useCouponCheck({
  user,
  setCouponApplied,
  setCouponDropped,
  refreshTick,
  subtotal,
  cartCoupon,
}: CheckoutState & CheckoutTotals) {
  useEffect(() => {
    if (!user || !cartCoupon || subtotal <= 0) return;
    let cancelled = false;
    user
      .getIdToken()
      .then(token =>
        fetch('/api/checkout/validate-coupon', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ code: cartCoupon, orderCents: subtotal }),
        }),
      )
      .then(async res => {
        if (cancelled) return;
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          setCouponApplied({ code: cartCoupon, discount: data.discountCents ?? 0 });
          setCouponDropped(null);
        }
        // Limite de tentativas ou falha do servidor não dizem que o cupom caiu.
        else if (res.status === 400 || res.status === 404) {
          setCouponApplied(null);
          setCouponDropped({ code: cartCoupon, reason: data.error ?? 'Não vale mais' });
        } else setCouponApplied(c => (c?.code === cartCoupon ? c : null));
      })
      .catch(() => {
        if (!cancelled) setCouponApplied(c => (c?.code === cartCoupon ? c : null));
      });
    return () => {
      cancelled = true;
    };
  }, [user, cartCoupon, subtotal, refreshTick, setCouponApplied, setCouponDropped]);
}
