'use client';

import { useEffect, useState } from 'react';

import { useAuth } from '@/lib/auth/AuthContext';
import { watchDoc } from '@/lib/firebase/lazyDb';
import type { Cart } from '@/types';

export function useCartCount(): number {
  const { buyer: user } = useAuth();
  // Guardado junto com o uid: trocou de conta, o número antigo não aparece.
  const [snap, setSnap] = useState<{ uid: string; count: number } | null>(null);

  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    return watchDoc<Cart>(['carts', uid], cart => {
      setSnap({ uid, count: cart?.items?.reduce((acc, item) => acc + item.quantity, 0) ?? 0 });
    });
  }, [user]);

  return user && snap?.uid === user.uid ? snap.count : 0;
}
