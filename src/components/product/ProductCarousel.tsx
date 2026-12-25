'use client';
import { useRef, useState, useEffect, useCallback } from 'react';

import type { Product } from '@/types';

import { ProductCard } from './ProductCard';

interface Props {
  products: Product[];
}

/**
 * Carrossel horizontal de produtos com setas, snap-scroll e fade nas bordas
 * pra indicar que tem mais conteúdo. Scroll nativo (funciona com swipe no
 * touch e trackpad), as setas só dão um empurrão de "uma tela" por vez.
 */
export function ProductCarousel({ products }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const updateArrows = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setCanPrev(el.scrollLeft > 4);
    setCanNext(el.scrollLeft < max - 4);
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    updateArrows();
    el.addEventListener('scroll', updateArrows, { passive: true });
    window.addEventListener('resize', updateArrows);
    return () => {
      el.removeEventListener('scroll', updateArrows);
      window.removeEventListener('resize', updateArrows);
    };
  }, [updateArrows, products.length]);

  const scrollByStep = (dir: 1 | -1) => {
    const el = trackRef.current;
    if (!el) return;
    const item = el.querySelector<HTMLElement>('[data-carousel-item]');
    const step = item ? item.offsetWidth + 12 : el.clientWidth * 0.85;
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  if (products.length === 0) return null;

  return (
    <div className="relative">
      {/* Setas, desktop, alinhadas com o título da seção */}
      {/* Só aparecem quando há o que rolar (com 2 produtos ficavam ali à toa,
          por cima do "Ver tudo"). */}
      <div className={`absolute -top-[66px] right-0 hidden gap-2 ${canPrev || canNext ? 'sm:flex' : ''}`}>
        <button
          type="button"
          onClick={() => scrollByStep(-1)}
          disabled={!canPrev}
          aria-label="Ver produtos anteriores"
          className="border border-mist flex h-10 w-10 items-center justify-center rounded-full text-mid transition-[border-color,color,opacity,scale] duration-150 hover:border-ink hover:text-ink active:scale-90 disabled:pointer-events-none disabled:opacity-25"
        >
          <svg
            aria-hidden="true"
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => scrollByStep(1)}
          disabled={!canNext}
          aria-label="Ver mais produtos"
          className="border border-mist flex h-10 w-10 items-center justify-center rounded-full text-mid transition-[border-color,color,opacity,scale] duration-150 hover:border-ink hover:text-ink active:scale-90 disabled:pointer-events-none disabled:opacity-25"
        >
          <svg
            aria-hidden="true"
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M9 18l6-6-6-6" />
          </svg>
        </button>
      </div>

      <div className="relative">
        {/* Fades nas bordas, só aparecem quando há mais conteúdo pra esse lado */}
        <div
          aria-hidden
          className={`pointer-events-none absolute top-0 bottom-0 left-0 z-10 w-10 bg-gradient-to-r from-paper to-transparent transition-opacity duration-200 sm:w-16 ${canPrev ? 'opacity-100' : 'opacity-0'}`}
        />
        <div
          aria-hidden
          className={`pointer-events-none absolute top-0 right-0 bottom-0 z-10 w-10 bg-gradient-to-l from-paper to-transparent transition-opacity duration-200 sm:w-16 ${canNext ? 'opacity-100' : 'opacity-0'}`}
        />

        <div
          ref={trackRef}
          className="scrollbar-none flex snap-x snap-mandatory scroll-pl-1 gap-3 overflow-x-auto pb-1 sm:gap-5"
        >
          {products.map(p => (
            <div key={p.id} data-carousel-item className="w-[44%] shrink-0 snap-start sm:w-[30%] lg:w-[22.5%]">
              {/* Carrossel fica no fim da página do produto: carrega lazy. */}
              <ProductCard product={p} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
