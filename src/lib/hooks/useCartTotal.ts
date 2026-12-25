'use client';

import { useEffect, useMemo, useState } from 'react';

import { useAuth } from '@/lib/auth/AuthContext';
import { watchDoc } from '@/lib/firebase/lazyDb';
import type { Cart } from '@/types';

const EMPTY_TOTAL = { total: 0, hasCoupon: false };

/**
 * Soma dos produtos do carrinho e se há cupom salvo nele. Com cupom, o frete
 * grátis conta os produtos menos o desconto (regra do pagamento), que só o
 * carrinho calcula: quem mostra a barra de frete grátis precisa saber.
 */
export function useCartTotal(): { total: number; hasCoupon: boolean } {
  const { buyer: user } = useAuth();
  const [snap, setSnap] = useState<{ uid: string; total: number; hasCoupon: boolean } | null>(null);

  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    return watchDoc<Cart>(['carts', uid], cart => {
      setSnap({
        uid,
        total: cart?.items?.reduce((acc, item) => acc + item.unitPrice * item.quantity, 0) ?? 0,
        hasCoupon: !!cart?.couponCode,
      });
    });
  }, [user]);

  return useMemo(
    () => (user && snap?.uid === user.uid ? { total: snap.total, hasCoupon: snap.hasCoupon } : EMPTY_TOTAL),
    [user, snap],
  );
}
