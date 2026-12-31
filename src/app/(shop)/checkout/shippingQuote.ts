import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { useEffect, useCallback, useRef } from 'react';

import { CHECKOUT_LOCK_KEY, CHECKOUT_LOCK_MS } from '@/lib/cart/constants';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { writeSession } from '@/lib/platform/safeStorage';
import { userMessage } from '@/lib/platform/userMessage';
import { onlyDigits } from '@/lib/shared/masks';
import type { ShippingOption } from '@/lib/shipping/types';

import type { CheckoutState } from './checkoutState';
import type { PaymentState } from './paymentState';

const SHIP_FAIL = 'Não conseguimos calcular o frete agora.';
const SHIP_OFFLINE = 'Sem internet para calcular o frete. Assim que a conexão voltar, calculamos de novo.';

// Cotação do frete pelo CEP (a resposta de um CEP antigo é descartada).
export function useShippingQuote({
  user,
  addr,
  shippingError,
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
      // Voltou ao CEP já cotado com a conta de outro no meio: cota de novo,
      // senão ficavam na tela as opções (ou o erro) do outro.
      const otherAsked = quoteCepRef.current !== '' && quoteCepRef.current !== clean;
      if (clean.length !== 8 || (clean === quotedCep && !otherAsked && !opts.force)) return;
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
          // Falha do servidor vira um texto com o próximo passo (antes
          // aparecia "Erro ao calcular frete"); recusa (CEP, sessão) passa
          // se for texto para o cliente (ver userMessage).
          const body = await res.json().catch(() => ({}));
          const msg = res.status >= 500 ? SHIP_FAIL : userMessage(body.error, SHIP_FAIL);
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
        if (!stale()) setShipErr(navigator.onLine ? SHIP_FAIL : SHIP_OFFLINE);
      } finally {
        if (!stale()) setShipLoad(false);
      }
    },
    [quotedCep, setQuotedCep, setSelShip, setShipErr, setShipLoad, setShipOpts],
  );

  // A cotação falhou (sem internet, servidor fora): quando a conexão volta,
  // cota de novo sozinha. Antes ficava o erro até a pessoa achar o botão.
  useEffect(() => {
    if (!shippingError) return;
    const again = () => void quoteShipping(addr.cep, { force: true });
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [shippingError, addr.cep, quoteShipping]);

  // "Montar junto" ligado: trava o carrinho para quem tem o link enquanto o
  // dono está aqui (renova a cada 5 min; some ao voltar pro carrinho ou
  // sozinha depois de CHECKOUT_LOCK_MS).
  useEffect(() => {
    if (!user) return;
    const ref = doc(db, 'carts', user.uid);
    const lock = () =>
      getDoc(ref)
        .then(snap => {
          if (!snap.data()?.share?.token) return;
          writeSession(CHECKOUT_LOCK_KEY, '1');
          return updateDoc(ref, { 'share.lockedUntil': Date.now() + CHECKOUT_LOCK_MS });
        })
        .catch(() => {});
    lock();
    const t = setInterval(lock, 5 * 60_000);
    return () => clearInterval(t);
  }, [user]);

  return { quoteCepRef, quoteShipping };
}

export type ShippingQuote = ReturnType<typeof useShippingQuote>;
