import { useEffect, useRef } from 'react';

/**
 * Mantém vivo o aviso de pedido deste aparelho: uma vez por abertura do
 * painel, com a permissão já dada, confere se o servidor ainda conhece o
 * aparelho e cadastra de novo se não conhecer. Antes, se a internet caísse ao
 * ligar ou o cadastro vencesse, os avisos paravam sem nenhum sinal.
 */
export function useKeepPush(ready: boolean, getIdToken: (() => Promise<string>) | undefined) {
  const done = useRef(false);
  useEffect(() => {
    if (!ready || !getIdToken || done.current) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    // Depois da tela pronta: o módulo de avisos não disputa com os pedidos.
    const t = setTimeout(() => {
      done.current = true;
      import('@/lib/firebase/messaging.client').then(m => m.keepPush(getIdToken)).catch(() => {});
    }, 5000);
    return () => clearTimeout(t);
  }, [ready, getIdToken]);
}
