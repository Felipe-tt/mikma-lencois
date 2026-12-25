'use client';
import { useNow } from '@/lib/hooks/useClientOnly';

const BUILD_YEAR = Number(process.env.NEXT_PUBLIC_BUILD_YEAR) || 2026;

/** Ano atual, lido no navegador; até montar, o do build (sem diferença na hidratação). */
export function CurrentYear() {
  const now = useNow();
  return now !== null ? new Date(now).getFullYear() : BUILD_YEAR;
}
