'use client';
import { useEffect, useState } from 'react';

import { Toast } from '@/components/ui/Toast';

type NetworkState = 'online' | 'offline' | 'voltou';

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

  useEffect(() => {
    const off = () => setState('offline');
    const on = () => setState(e => (e === 'offline' ? 'voltou' : e));
    if (!navigator.onLine) off();
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    return () => {
      window.removeEventListener('offline', off);
      window.removeEventListener('online', on);
    };
  }, []);

  return (
    <Toast
      open={state !== 'online'}
      duration={state === 'voltou' ? 2500 : undefined}
      onTimeout={() => setState('online')}
      resetKey={state}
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
              <span className="text-paper/70"> O que já está aberto continua aqui.</span>
            </span>
          )}
        </p>
      )}
    </Toast>
  );
}
