'use client';
import { useEffect, useState } from 'react';

/**
 * Detecta quando a aba volta de um período parado em segundo plano (ex:
 * usuário trocou de aba/app e voltou minutos depois) e por quanto tempo
 * ficou assim. É nesse momento que o Firebase Auth força refresh do token
 * e os listeners do Firestore (onSnapshot) precisam reconectar, processo
 * que pode levar alguns segundos e, sem nenhum indicador, parece que o
 * painel travou (a página antiga continua na tela, parada, sem skeleton,
 * porque cada onSnapshot já tinha resolvido `loading` uma vez antes).
 *
 * Limiar de 60s: trocas rápidas de aba não devem mostrar nada, só vale a
 * pena avisar quando o tempo parado é grande o suficiente pra justificar
 * uma reconexão real.
 */
const IDLE_THRESHOLD_MS = 60_000;
const MAX_BANNER_MS = 6_000; // some sozinho mesmo se nada confirmar a reconexão

function usePanelReconnecting() {
  const [reconnecting, setReconnecting] = useState(false);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let hiddenAt: number | null = null;

    function handleVisibilityChange() {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }
      // Voltou a ficar visível.
      if (hiddenAt !== null && Date.now() - hiddenAt >= IDLE_THRESHOLD_MS) {
        setReconnecting(true);
        setTimeout(() => setReconnecting(false), MAX_BANNER_MS);
      }
      hiddenAt = null;
    }

    function handleOnline() {
      // Voltou a ter rede depois de ter caído, mesmo cenário de
      // reconexão silenciosa do Firestore.
      setOffline(false);
      setReconnecting(true);
      setTimeout(() => setReconnecting(false), MAX_BANNER_MS);
    }
    const handleOffline = () => setOffline(true);

    if (!navigator.onLine) handleOffline();
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  return { reconnecting, offline };
}

export function PanelReconnectingBanner() {
  const { reconnecting, offline } = usePanelReconnecting();

  // Sem internet o painel não dizia nada: a venda ficava na fila do aparelho e
  // a pessoa repetia, ou fechava o app achando que já tinha ido.
  if (offline) {
    return (
      <p
        data-no-print
        role="status"
        className="pointer-events-none fixed top-3 left-1/2 z-[110] w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 animate-fade-in rounded-xl bg-ink px-4 py-2.5 text-center text-sm font-medium text-paper shadow-lg"
      >
        Sem internet. Venda e estoque ficam guardados neste aparelho. Pedidos só mudam quando ela voltar.
      </p>
    );
  }

  if (!reconnecting) return null;

  return (
    <div
      data-no-print
      className="fixed top-3 left-1/2 z-[110] flex -translate-x-1/2 animate-fade-in items-center gap-2 rounded-sm bg-ink px-3.5 py-2 text-sm font-medium text-paper shadow-lg sm:text-[12px]"
      role="status"
      aria-live="polite"
    >
      <svg aria-hidden="true" className="shrink-0 animate-spin" width="13" height="13" viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" opacity="0.3" />
        <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      Reconectando…
    </div>
  );
}
