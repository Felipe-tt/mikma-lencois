'use client';
import { useEffect, useState } from 'react';

/** Esqueleto ainda na tela: a tela atual espera os dados dela. */
const LOADING = '[aria-busy="true"], .skeleton';
/** Teto: tela que nunca tira o esqueleto (lista vazia, erro) não segura a pré-carga para sempre. */
const MAX_WAIT_MS = 4000;
/** Sem requestIdleCallback (Safari antigo): uma folga curta depois dos dados. */
const IDLE_FALLBACK_MS = 300;

/**
 * Libera a pré-carga dos links do menu só depois que a tela atual mostrou os
 * dados. Antes, a barra de baixo baixava o JS das outras 4 telas (~400 KB)
 * ao mesmo tempo que a tela aberta buscava os pedidos, e no 4G fraco os
 * números chegavam quase 1 s depois. Volta `true` uma vez e fica assim:
 * a moldura não desmonta ao trocar de tela.
 */
export function usePrefetchAfterScreen(ready: boolean, containerId: string): boolean {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    if (!ready || allowed) return;
    const root = document.getElementById(containerId);
    let idle = 0;
    let fallback: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const release = () => {
      if (done) return;
      done = true;
      observer.disconnect();
      clearTimeout(cap);
      const go = () => setAllowed(true);
      if ('requestIdleCallback' in window) idle = requestIdleCallback(go, { timeout: 1000 });
      else fallback = setTimeout(go, IDLE_FALLBACK_MS);
    };
    const check = () => {
      if (!root?.querySelector(LOADING)) release();
    };
    const observer = new MutationObserver(check);
    if (root) {
      observer.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-busy', 'class'],
      });
    }
    const cap = setTimeout(release, MAX_WAIT_MS);
    check();
    return () => {
      observer.disconnect();
      clearTimeout(cap);
      clearTimeout(fallback);
      if (idle) cancelIdleCallback(idle);
    };
  }, [ready, allowed, containerId]);
  return allowed;
}
