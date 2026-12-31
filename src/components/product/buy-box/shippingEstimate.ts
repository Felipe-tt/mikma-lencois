import { useEffect, useRef } from 'react';

import { saveTypedCep } from '@/lib/cart/cartCep';
import { maskCep, onlyDigits } from '@/lib/shared/masks';

import type { BuyState } from './buyState';

// Cotação do frete pelo CEP, refeita quando a quantidade muda.
export function useShippingEstimate({
  product,
  addedCount,
  adding,
  buyingNow,
  cartCount,
  setShipLoading,
  shipOptions,
  setShipOptions,
  setShipError,
  quotedCepRef,
  quotedQtyRef,
  shipSeqRef,
  cepValue,
  qty,
}: BuyState) {
  const shipListRef = useRef<HTMLDivElement>(null);
  const revealShipRef = useRef(false);
  async function calcShipping(value = cepValue, auto = false) {
    const clean = onlyDigits(value);
    revealShipRef.current = auto && clean.length === 8 && matchMedia('(pointer: coarse)').matches;
    if (revealShipRef.current && document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    if (clean.length !== 8) {
      setShipError('Digite os 8 números do CEP.');
      return;
    }
    quotedCepRef.current = clean;
    quotedQtyRef.current = qty;
    const seq = ++shipSeqRef.current;
    // A cotação anterior fica na tela (apagada) até a nova chegar: a caixa
    // não encolhe e cresce de novo a cada cálculo.
    setShipLoading(true);
    setShipError(null);
    try {
      const res = await fetch(`/api/products/${product.id}/shipping-estimate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ destCep: clean, qty }),
      });
      const data = await res.json().catch(() => ({}));
      if (seq !== shipSeqRef.current) return;
      if (!res.ok) {
        setShipOptions(null);
        setShipError(data.error || 'Não deu para calcular o frete agora. Tente de novo em instantes.');
        return;
      }
      setShipOptions(data.options ?? []);
      if (revealShipRef.current) {
        revealShipRef.current = false;
        // Dois quadros: a lista nova já montou e o teclado já desceu.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
            shipListRef.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
          }),
        );
      }
      // O carrinho e o checkout aproveitam o CEP (lib/cart/cartCep.ts).
      saveTypedCep(clean);
    } catch {
      if (seq !== shipSeqRef.current) return;
      setShipOptions(null);
      setShipError('Sem conexão. Confira a internet e tente de novo.');
    } finally {
      if (seq === shipSeqRef.current) setShipLoading(false);
    }
  }

  function dropQuote() {
    shipSeqRef.current++;
    quotedCepRef.current = '';
    setShipLoading(false);
    setShipOptions(null);
  }

  // Quantidade mudou depois de cotar: o prazo e o valor podem mudar (mais
  // peças, caixa maior). Espera os toques no +/− pararem antes de cotar.
  useEffect(() => {
    if (!shipOptions || !quotedCepRef.current || qty === quotedQtyRef.current) return;
    const t = setTimeout(() => calcShipping(quotedCepRef.current), 400);
    return () => clearTimeout(t);
    // calcShipping é recriada a cada render e lê o qty desta renderização.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qty, shipOptions]);

  // Enquanto o listener ainda traz o número de antes, mostra o já somado.
  const shownCartCount = addedCount && cartCount === addedCount.before ? addedCount.after : cartCount;

  const cepMasked = maskCep(cepValue);
  const busy = adding || buyingNow;

  return { shipListRef, revealShipRef, calcShipping, dropQuote, shownCartCount, cepMasked, busy };
}

export type ShippingEstimate = ReturnType<typeof useShippingEstimate>;
