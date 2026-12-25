import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { useEffect, useCallback, useRef } from 'react';

import { CHECKOUT_LOCK_MS } from '@/lib/cart/constants';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { onlyDigits } from '@/lib/shared/masks';
import type { ShippingOption } from '@/lib/shipping/types';

import type { CheckoutState } from './checkoutState';
import type { PaymentState } from './paymentState';

// Cotação do frete pelo CEP (a resposta de um CEP antigo é descartada).
export function useShippingQuote({
  user,
  setShipOpts,
  setSelShip,
  setShipLoad,
  setShipErr,
  quotedCep,
  setQuotedCep,
}: CheckoutState & PaymentState) {
  const quoteCepRef = useRef('');
  const quoteShipping = useCallback(
    async (cep: string, opts: { force?: boolean; keep?: string } = {}) => {
      const clean = onlyDigits(cep);
      if (clean.length !== 8 || (clean === quotedCep && !opts.force)) return;
      quoteCepRef.current = clean;
      const stale = () => quoteCepRef.current !== clean;
      setShipLoad(true);
      setShipErr('');
      setShipOpts([]);
      setSelShip(null);
      try {
        const token = await auth.currentUser!.getIdToken();
        const res = await fetch('/api/shipping/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ destCep: clean }),
        });
        if (!res.ok) {
          const msg = (await res.json().catch(() => ({}))).error ?? 'Erro ao calcular frete';
          if (!stale()) setShipErr(msg);
          return;
        }
        const data = await res.json().catch(() => ({}));
        if (stale()) return;
        const options = (Array.isArray(data.options) ? data.options : []) as ShippingOption[];
        setShipOpts(options);
        // Nunca pré-seleciona a retirada: quem passa rápido pagaria por uma
        // retirada sem perceber. Marca a entrega mais barata (ou, ao cotar de
        // novo o mesmo CEP, a que a pessoa já tinha escolhido).
        setSelShip(options.find(o => o.carrier === opts.keep) ?? options.find(o => o.carrier !== 'pickup') ?? null);
        setQuotedCep(clean);
      } catch {
        if (!stale()) setShipErr('Não foi possível calcular o frete. Tente novamente.');
      } finally {
        if (!stale()) setShipLoad(false);
      }
    },
    [quotedCep, setQuotedCep, setSelShip, setShipErr, setShipLoad, setShipOpts],
  );

  // "Montar junto" ligado: trava o carrinho para quem tem o link enquanto o
  // dono está aqui (renova a cada 5 min; some ao voltar pro carrinho ou
  // sozinha depois de CHECKOUT_LOCK_MS).
  useEffect(() => {
    if (!user) return;
    const ref = doc(db, 'carts', user.uid);
    const lock = () =>
      getDoc(ref)
        .then(snap => {
          if (snap.data()?.share?.token) return updateDoc(ref, { 'share.lockedUntil': Date.now() + CHECKOUT_LOCK_MS });
        })
        .catch(() => {});
    lock();
    const t = setInterval(lock, 5 * 60_000);
    return () => clearInterval(t);
  }, [user]);

  return { quoteCepRef, quoteShipping };
}

export type ShippingQuote = ReturnType<typeof useShippingQuote>;
