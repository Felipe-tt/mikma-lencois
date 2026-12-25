'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Aviso curto ("Copiado!", "Salvo"): liga e se desliga sozinho depois de
 * `ms`. Clicar de novo reinicia a contagem (com o setTimeout solto o
 * segundo clique sumia antes da hora) e o timer some se a tela fechar.
 */
export function useFlash(ms: number): [on: boolean, flash: () => void, clear: () => void] {
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const clear = useCallback(() => {
    clearTimeout(timer.current);
    setOn(false);
  }, []);
  const flash = useCallback(() => {
    clearTimeout(timer.current);
    setOn(true);
    timer.current = setTimeout(() => setOn(false), ms);
  }, [ms]);
  return [on, flash, clear];
}
