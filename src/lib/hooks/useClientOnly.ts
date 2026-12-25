'use client';

import { useCallback, useSyncExternalStore } from 'react';

const noopSubscribe = () => () => {};

/**
 * false no servidor e na hidratação, true depois. Para o que só existe no
 * navegador (tema, mídia, relógio do aparelho) sem erro de hidratação e sem
 * o "setMounted(true)" dentro de um effect.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

/**
 * Lê um valor do navegador (matchMedia, localStorage...) depois da
 * hidratação; no servidor e no primeiro render devolve `serverValue`.
 * `read` precisa devolver um valor estável (primitivo) entre chamadas.
 */
export function useClientValue<T extends string | number | boolean | null>(read: () => T, serverValue: T): T {
  return useSyncExternalStore(noopSubscribe, read, () => serverValue);
}

// Relógio compartilhado: um intervalo só para todos que mostram a hora.
const TICK_MS = 60_000;
let now = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

function subscribeClock(listener: () => void) {
  if (listeners.size === 0) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach(l => l());
    }, TICK_MS);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) clearInterval(timer);
  };
}

function readClock() {
  // Parado ou atrasado (aba em segundo plano segura o intervalo): renova.
  // Fora isso devolve o mesmo valor, como o React exige entre leituras.
  if (Date.now() - now >= TICK_MS) now = Date.now();
  return now;
}

/**
 * Hora atual em ms, atualizada a cada minuto; null no servidor e na
 * hidratação (assim "aberto agora", ano e prazos não divergem do HTML).
 */
export function useNow(): number | null {
  return useSyncExternalStore(subscribeClock, readClock, () => null);
}

/** `matchMedia(query).matches`, acompanhando mudanças; false no servidor. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mq = window.matchMedia(query);
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
