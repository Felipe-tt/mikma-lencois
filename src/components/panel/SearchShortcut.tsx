'use client';
import { useEffect, type RefObject } from 'react';

/**
 * "/" leva à busca da tela, como no Gmail e no GitHub: no computador, quem
 * atende o dia todo não precisa ir até o campo com o mouse. Não age
 * enquanto se digita em outro campo, com Ctrl/⌘/Alt, nem com um diálogo
 * aberto por cima.
 */
export function useSearchShortcut(ref: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || e.isComposing) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      // Só diálogo aberto de verdade (a gaveta do menu fica no DOM com aria-modal="false").
      if (document.querySelector('[aria-modal="true"], dialog[open]')) return;
      const el = ref.current;
      if (!el || el.offsetParent === null) return;
      e.preventDefault();
      el.focus();
      el.select();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [ref]);
}

/**
 * Tecla "/" discreta no fim do campo de busca, só no computador e só com o
 * campo vazio e sem foco. O input precisa da classe `peer` e vir antes.
 */
export function ShortcutHint({ className = 'right-3' }: { className?: string }) {
  return (
    <kbd
      aria-hidden="true"
      className={`border-mist border pointer-events-none absolute top-1/2 hidden h-5 min-w-5 -translate-y-1/2 items-center justify-center rounded-md px-1 font-sans text-[13px] leading-none text-faint transition-opacity duration-150 peer-focus:opacity-0 peer-[:not(:placeholder-shown)]:opacity-0 sm:text-[12px] pointer-fine:flex ${className}`}
    >
      /
    </kbd>
  );
}
