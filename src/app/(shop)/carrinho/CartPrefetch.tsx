'use client';
import { useEffect } from 'react';

import { useAuth } from '@/components/providers/AuthContext';

import { prefetchCart } from './cartPrefetch';

/**
 * Fica no layout, fora da página: o JS da página espera o SDK do banco (o
 * maior pedaço do site) e este não. Assim o estoque e as fotos da última
 * visita começam a vir assim que se sabe quem é a pessoa, antes de a
 * página do carrinho terminar de abrir (ver cartPrefetch).
 */
export function CartPrefetch() {
  const uid = useAuth().buyer?.uid;
  useEffect(() => {
    if (uid) prefetchCart(uid);
  }, [uid]);
  return null;
}
