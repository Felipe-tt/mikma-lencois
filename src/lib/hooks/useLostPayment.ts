import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { useEffect, useEffectEvent, useState } from 'react';

import { db } from '@/lib/firebase/db';

const PAID = new Set(['paid', 'preparing', 'shipped', 'delivered']);

/**
 * Cobrança no cartão que saiu sem a resposta voltar (o sinal caiu): procura o
 * pedido daquele toque e avisa quando o pagamento entrar. Sem isso, quem já
 * tinha pago ia parar no carrinho vazio, sem saber.
 */
export function useLostPayment(uid: string | undefined, onPaid: (orderId: string) => void) {
  const [attempt, setAttempt] = useState<string | null>(null);
  const paid = useEffectEvent(onPaid);
  useEffect(() => {
    if (!uid || !attempt) return;
    return onSnapshot(
      query(collection(db, 'orders'), where('userId', '==', uid), where('payment.attemptId', '==', attempt), limit(1)),
      snap => {
        const order = snap.docs[0];
        if (!order || !PAID.has(order.data().status as string)) return;
        setAttempt(null);
        paid(order.id);
      },
      err => console.error('[checkout] pedido da cobrança sem resposta:', err),
    );
  }, [uid, attempt]);
  return setAttempt;
}
