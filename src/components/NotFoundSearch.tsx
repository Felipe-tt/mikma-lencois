'use client';
import { useEffect, useRef } from 'react';

import { wordsFromPath } from '@/lib/catalog/notFoundWords';

/**
 * Busca da página 404, já com as palavras do endereço quebrado: quem chega
 * por um link antigo como /produtos/lencol-casal-branco encontra "lencol
 * casal branco" no campo e só confirma. Código de produto (letras e números
 * misturados) não vira palavra: aí o campo fica vazio, com o exemplo.
 * É um formulário comum (GET em /produtos): funciona sem JavaScript.
 */
export function NotFoundSearch() {
  const input = useRef<HTMLInputElement>(null);
  // Lido no navegador: o HTML da 404 é o mesmo para qualquer endereço.
  useEffect(() => {
    const el = input.current;
    if (el && !el.value) el.value = wordsFromPath(window.location.pathname);
  }, []);
  return (
    <form action="/produtos" method="get" role="search" className="flex w-full max-w-[22rem] items-stretch gap-2">
      <label htmlFor="busca-404" className="sr-only">
        Buscar produtos
      </label>
      <input
        id="busca-404"
        ref={input}
        name="q"
        type="search"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        placeholder="Lençol casal, fronha…"
        className="border border-mist bg-paper min-h-11 min-w-0 flex-1 rounded-full px-4 text-[14px] text-ink transition-[border-color,box-shadow] duration-150 outline-none placeholder:text-faint hover:border-mist-d focus:border-clay/60 focus:ring-2 focus:ring-clay/[0.12]"
      />
      <button type="submit" className="btn-primary min-h-11 shrink-0 px-5 text-[13px]">
        Buscar
      </button>
    </form>
  );
}
