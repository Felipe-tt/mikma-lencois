'use client';

import { doc, onSnapshot } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { db } from '@/lib/firebase/db';
import { replacementPayBy, replacementState, type ReplacementState } from '@/lib/returns/replacementState';

export const REPLACEMENT_EXPIRED =
  'O prazo para pagar a peça nova acabou. Se ainda quiser, fale com a loja para liberar de novo.';

export interface Replacement {
  orderId: string;
  state: ReplacementState;
  payBy?: string;
}

/** Pedido da peça nova da troca, ao vivo. null enquanto não carrega ou não existe. */
export function useReplacementOrder(orderId: string | undefined): Replacement | null {
  const [replacement, setReplacement] = useState<Replacement | null>(null);
  useEffect(() => {
    if (!orderId) return;
    return onSnapshot(
      doc(db, 'orders', orderId),
      snap => {
        const order = snap.data();
        setReplacement(order ? { orderId, state: replacementState(order), payBy: replacementPayBy(order) } : null);
      },
      () => setReplacement(null),
    );
  }, [orderId]);
  return replacement?.orderId === orderId ? replacement : null;
}
