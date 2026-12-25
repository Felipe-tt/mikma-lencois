'use client';
import { useState } from 'react';

import { useHydrated } from '@/lib/hooks/useClientOnly';
import { writeLocal } from '@/lib/platform/safeStorage';

export function ThemeToggle() {
  const mounted = useHydrated();
  // null: ainda segue a classe que o script do <head> pôs no <html>.
  const [choice, setChoice] = useState<boolean | null>(null);
  const dark = choice ?? (mounted && document.documentElement.classList.contains('dark'));

  function toggle() {
    const next = !dark;
    setChoice(next);
    if (next) {
      document.documentElement.classList.add('dark');
      writeLocal('mikma-theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      writeLocal('mikma-theme', 'light');
    }
  }

  // Evita mismatch de hydration
  if (!mounted) {
    return <div className="h-11 w-11" />;
  }

  return (
    <button
      onClick={toggle}
      aria-label={dark ? 'Ativar modo claro' : 'Ativar modo escuro'}
      title={dark ? 'Modo claro' : 'Modo escuro'}
      className="flex h-11 w-11 items-center justify-center rounded-full text-mid transition-colors duration-150 hover:bg-warm hover:text-ink"
    >
      {dark ? (
        /* Sol */
        <svg
          aria-hidden="true"
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
        </svg>
      ) : (
        /* Lua */
        <svg
          aria-hidden="true"
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      )}
    </button>
  );
}
