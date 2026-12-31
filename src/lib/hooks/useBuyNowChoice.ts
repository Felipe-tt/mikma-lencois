'use client';

import { useMemo, useSyncExternalStore } from 'react';

import { parseChoice, readRawChoice } from '@/lib/cart/buyNowChoice';

const noSubscribe = () => () => {};

/** Escolha do último "Comprar agora" deste produto, como estava ao abrir a página. */
export function useBuyNowChoice(productId: string) {
  const raw = useSyncExternalStore(noSubscribe, readRawChoice, () => '');
  // Uma leitura só: o prazo não vence com a página aberta, trocando a escolha.
  return useMemo(() => parseChoice(raw, productId), [raw, productId]);
}
