'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { useAuthModal } from '@/components/providers/AuthModalContext';
import { useWishlist, type ToggleResult } from '@/lib/hooks/useWishlist';

const HEART = 'M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.6l-1-1a5.5 5.5 0 00-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 000-7.8z';

/**
 * Coração dos favoritos (cartão e página do produto). O recheio cresce do
 * centro ao favoritar, em vez de trocar de vazio para cheio num quadro.
 * `popped` só depois de um toque: sem isso, todos os favoritos "pulavam"
 * juntos quando a lista carregava.
 */
export function HeartIcon({ favorite, popped, size = 16 }: { favorite: boolean; popped: boolean; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={favorite ? '#b45744' : 'currentColor'}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={favorite ? (popped ? 'animate-heart-pop' : '') : 'text-ink/70'}
    >
      <path
        fill="#b45744"
        stroke="none"
        className={`origin-center transition-[scale] duration-300 ease-(--ease-enter) [transform-box:fill-box] ${favorite ? `scale-100 ${popped ? 'motion-safe:starting:scale-0' : ''}` : 'scale-0'}`}
        d={HEART}
      />
      <path d={HEART} />
    </svg>
  );
}

const TIP: Record<Exclude<ToggleResult, 'signed-out'>, string> = {
  added: 'Salvo nos favoritos',
  removed: 'Tirado dos favoritos',
  failed: 'Não deu para salvar. Tente de novo.',
};

/**
 * Favoritar na página do produto, ao lado do compartilhar. Sem login, pede
 * para entrar e salva assim que a pessoa entra (sem sair da página). Depois
 * do toque, um aviso curto perto do botão diz o que aconteceu, com o
 * caminho para a lista; o leitor de tela ouve o mesmo texto.
 */
export function FavoriteButton({ productId }: { productId: string }) {
  const { isFavorite, toggle } = useWishlist();
  const { requireAuth } = useAuthModal();
  const favorite = isFavorite(productId);
  const [pops, setPops] = useState(0);
  const [result, setResult] = useState<Exclude<ToggleResult, 'signed-out'> | null>(null);
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function show(r: ToggleResult) {
    if (r === 'signed-out') return;
    setResult(r);
    setShown(true);
    clearTimeout(timer.current);
    // O "Ver favoritos" precisa de tempo para ser tocado.
    timer.current = setTimeout(() => setShown(false), r === 'added' ? 4000 : 2500);
  }

  function onClick() {
    requireAuth(() => {
      setPops(n => n + 1);
      void toggle(productId).then(show);
    }, 'Entre para salvar nos favoritos.');
  }

  return (
    <span className="relative inline-flex shrink-0">
      <button
        type="button"
        onClick={onClick}
        aria-label={favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
        aria-pressed={favorite}
        className="flex size-11 items-center justify-center rounded-full text-mid transition-[background-color,color,scale] duration-150 ease-out hover:bg-warm hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.94] motion-reduce:active:scale-100"
      >
        <HeartIcon key={pops} favorite={favorite} popped={pops > 0} size={19} />
      </button>
      <span
        className={`absolute top-full right-0 z-10 mt-1 flex items-center gap-2 rounded-lg bg-ink py-1.5 pr-1.5 pl-2.5 text-[12px] font-medium whitespace-nowrap text-paper transition-[opacity,translate,visibility] duration-150 ease-out motion-reduce:translate-y-0 ${shown ? 'translate-y-0 opacity-100' : 'pointer-events-none invisible -translate-y-1 opacity-0'} ${result === 'added' ? '' : 'pr-2.5'}`}
      >
        <span role="status">{result ? TIP[result] : ''}</span>
        {result === 'added' && (
          <Link
            href="/favoritos"
            tabIndex={shown ? undefined : -1}
            className="relative rounded-md bg-paper/15 px-2 py-1 font-semibold text-paper transition-colors after:absolute after:inset-x-0 after:-inset-y-2 after:content-[''] hover:bg-paper/25"
          >
            Ver favoritos
          </Link>
        )}
      </span>
    </span>
  );
}
