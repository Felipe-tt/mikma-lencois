import { useState } from 'react';

/**
 * "Tentar de novo" que recarrega a página só se a internet responder. O aviso
 * aparece justamente sem sinal, e recarregar sem rede trocava o painel pela
 * tela de erro do navegador.
 */
export function useSafeReload() {
  const [checking, setChecking] = useState(false);
  const [offline, setOffline] = useState(false);

  async function reload() {
    if (checking) return;
    setChecking(true);
    setOffline(false);
    try {
      // Qualquer resposta serve: só interessa saber se a rede respondeu.
      await fetch('/favicon-16.png', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(6_000) });
      window.location.reload();
    } catch {
      setOffline(true);
      setChecking(false);
    }
  }
  return { reload, checking, offline };
}
