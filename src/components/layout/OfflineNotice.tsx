'use client';
import { useEffect, useState } from 'react';

import { Toast } from '@/components/ui/Toast';

type NetworkState = 'online' | 'offline' | 'voltou';

/**
 * Link para outra página da loja, tocado sem internet. O Next tenta buscar a
 * página e, sem resposta, abre o endereço do jeito antigo: o navegador
 * trocava a loja pela própria tela de "sem internet" (o dinossauro) e o que
 * estava na tela (carrinho, formulário) sumia.
 */
function offlinePageLink(e: MouseEvent): boolean {
  if (navigator.onLine || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== '_self') || a.hasAttribute('download')) {
    return false;
  }
  const url = new URL(a.href, window.location.href);
  // Fora da loja (WhatsApp, mapa) ou só uma âncora nesta mesma página.
  if (url.origin !== window.location.origin) return false;
  return url.pathname !== window.location.pathname || url.search !== window.location.search;
}

/**
 * A internet caiu (túnel, elevador, Wi-Fi da loja): um aviso curto diz isso
 * e que o que já está na tela continua ali. Antes não havia sinal nenhum: o
 * toque em "Adicionar" ou num link simplesmente não respondia, e parecia
 * defeito do site. Quando a conexão volta, o aviso troca para "Conectado de
 * novo" e sai sozinho. Mesmo lugar e jeito do aviso de item removido do
 * carrinho (em cima no celular, embaixo no computador).
 */
export function OfflineNotice() {
  const [state, setState] = useState<NetworkState>('online');
  // Toque num link sem internet: o aviso diz para tentar de novo depois e
  // entra outra vez (resetKey), para o toque ter resposta visível.
  const [blocked, setBlocked] = useState(0);

  useEffect(() => {
    const off = () => setState('offline');
    const on = () => {
      setBlocked(0);
      setState(e => (e === 'offline' ? 'voltou' : e));
    };
    // Captura no document: roda antes do clique do <Link> (React escuta na
    // raiz) e, registrado antes dela, da barra de carregamento do topo, que
    // ficava parada esperando uma página que não vem.
    const click = (e: MouseEvent) => {
      if (!offlinePageLink(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setState('offline');
      setBlocked(n => n + 1);
    };
    document.addEventListener('click', click, true);
    if (!navigator.onLine) off();
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    return () => {
      window.removeEventListener('offline', off);
      window.removeEventListener('online', on);
      document.removeEventListener('click', click, true);
    };
  }, []);

  return (
    <Toast
      open={state !== 'online'}
      duration={state === 'voltou' ? 2500 : undefined}
      onTimeout={() => setState('online')}
      resetKey={`${state}${blocked}`}
      from="above-mobile"
      className="fixed top-[72px] left-1/2 z-40 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 sm:top-auto sm:bottom-[calc(1.5rem+env(safe-area-inset-bottom))]"
    >
      {state !== 'online' && (
        <p className="flex items-center gap-2.5 rounded-full bg-ink px-5 py-3 text-[13px] text-paper shadow-lg">
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full transition-colors duration-200 ${state === 'voltou' ? 'bg-green-400' : 'bg-paper/40'}`}
          />
          {state === 'voltou' ? (
            <span className="font-semibold">Conectado de novo</span>
          ) : (
            <span>
              <span className="font-semibold">Sem internet.</span>
              <span className="text-paper/70">
                {blocked ? ' Abra de novo quando a conexão voltar.' : ' O que já está aberto continua aqui.'}
              </span>
            </span>
          )}
        </p>
      )}
    </Toast>
  );
}
