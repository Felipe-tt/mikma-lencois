'use client';
import { useState } from 'react';

/**
 * Aviso curto no rodapé do painel (acima da barra de baixo no celular).
 * Antes o aviso aparecia e sumia de uma vez, e o leitor de tela não lia:
 * agora sobe com um fade curto, sai um pouco mais rápido e a região fica
 * sempre na página (role="status"), então cada texto novo é anunciado.
 * Com "menos movimento" ligado no aparelho, só o fade.
 */
export function PainelToast({ message }: { message: string }) {
  // Guarda o último texto para ele continuar visível durante a saída.
  const [shown, setShown] = useState(message);
  if (message && message !== shown) setShown(message);
  const visible = !!message;

  return (
    <div
      role="status"
      aria-live="polite"
      onTransitionEnd={e => { if (!visible && e.propertyName === 'opacity') setShown(''); }}
      className={`above-panel-tabbar-toast fixed right-4 left-4 z-50 rounded-xl bg-ink px-5 py-3 text-[13px] font-semibold text-paper shadow-lg transition-[opacity,translate] sm:right-6 sm:left-auto sm:max-w-sm ${
        visible
          ? 'translate-y-0 opacity-100 duration-200 ease-out'
          : 'pointer-events-none translate-y-2 opacity-0 duration-150 ease-in motion-reduce:translate-y-0'
      } ${shown ? '' : 'invisible'}`}
    >
      {shown}
    </div>
  );
}
