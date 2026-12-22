'use client';

import Link, { useLinkStatus } from 'next/link';
import { useLayoutEffect, useRef, useState } from 'react';
import { useNavigationPending } from '@/components/ui/NavigationProgress';

/**
 * Resultados do catálogo. Trocar aba, tamanho ou ordem é navegação para a
 * mesma página: o loading.tsx não aparece e a lista antiga ficava parada até
 * a nova chegar. Enquanto carrega, a lista atual fica esmaecida no lugar.
 * Antes ela virava 8 esqueletos: a página encolhia, a rolagem pulava (com 48
 * produtos, quem estava no meio da lista ia parar no rodapé) e crescia de
 * novo quando a lista chegava.
 */
export function CatalogResults({ children }: { children: React.ReactNode }) {
  const { visible, to } = useNavigationPending();
  // "Ver mais" só acrescenta: a lista fica como está e o botão mostra que carrega.
  const loading = visible && to?.pathname === '/produtos' && !onlyPageChanged(to);
  return (
    <div aria-busy={loading || undefined}
      className={`transition-opacity ${loading ? 'pointer-events-none opacity-45 duration-150 ease-out' : 'duration-200 ease-in'}`}>
      <span role="status" className="sr-only">{loading ? 'Carregando produtos' : ''}</span>
      {children}
    </div>
  );
}

function onlyPageChanged(to: URL) {
  const here = new URLSearchParams(window.location.search);
  const next = new URLSearchParams(to.search);
  here.delete('pagina'); next.delete('pagina');
  here.sort(); next.sort();
  return here.toString() === next.toString();
}

/** Texto do "Ver mais produtos": vira "Carregando…" com o toque, sem o botão mudar de largura. */
export function LoadMoreLabel() {
  const { pending } = useLinkStatus();
  return (
    <span className="grid">
      <span className={`col-start-1 row-start-1 ${pending ? 'invisible' : ''}`}>Ver mais produtos</span>
      <span aria-hidden={!pending} className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 ${pending ? '' : 'invisible'}`}>
        <span className="spinner-dark" aria-hidden="true" />Carregando…
      </span>
    </span>
  );
}

/**
 * Abas de categoria (a barra fixa). Duas coisas que a pessoa sente:
 * - o traço embaixo da aba desliza da aba antiga para a nova no toque (antes
 *   um sumia e o outro crescia no lugar, sem dizer de onde para onde);
 * - quem já tinha descido a lista volta ao começo dela, logo abaixo da
 *   barra (com scroll={false} ficava no meio da categoria nova).
 * Com "menos movimento", o traço só troca de lugar e a rolagem é direta.
 * Sem JavaScript, cada aba mostra o próprio traço, como antes.
 */
export function CategoryTabs({ items, showCount }: {
  items: { name: string; href: string; count: number; on: boolean }[];
  showCount: boolean;
}) {
  const serverOn = items.find(i => i.on)?.name ?? null;
  // A aba marca no toque, sem esperar a página nova chegar.
  const [picked, setPicked] = useState<{ name: string; from: string | null } | null>(null);
  const active = picked && picked.from === serverOn ? picked.name : serverOn;
  const list = useRef<HTMLUListElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const ul = list.current, el = bar.current;
    if (!ul || !el) return;
    const place = () => {
      // A aba tocada vale mais que a marcada pelo servidor (ainda a antiga).
      const link = ul.querySelector<HTMLElement>('[data-picked]') ?? ul.querySelector<HTMLElement>('[aria-current="page"]');
      if (!link) { el.style.opacity = '0'; return; }
      el.style.opacity = '1';
      el.style.transform = `translateX(${link.offsetLeft}px) scaleX(${link.offsetWidth})`;
    };
    place();
    setReady(true);
    const ro = new ResizeObserver(place);
    ro.observe(ul);
    return () => ro.disconnect();
  }, [active]);

  function choose(e: React.MouseEvent<HTMLAnchorElement>, name: string) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    setPicked({ name, from: serverOn });
    const target = document.getElementById('catalogo-lista');
    if (!target) return;
    const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
    if (target.getBoundingClientRect().top >= margin - 1) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
  }

  return (
    <ul ref={list} className="relative flex h-12 w-max items-stretch gap-6 sm:gap-8">
      {items.map(c => {
        const on = active === c.name;
        return (
          <li key={c.name} className="flex">
            <Link href={c.href} scroll={false} onClick={e => choose(e, c.name)}
              aria-current={c.on ? 'page' : undefined}
              data-picked={on && !c.on ? '' : undefined}
              className={`relative flex items-center gap-1.5 text-[13.5px] whitespace-nowrap transition-colors duration-200 ${on ? 'font-semibold text-ink' : 'text-mid hover:text-ink'}`}>
              {c.name}
              {showCount && <span className={`tabular-nums text-[10.5px] ${on ? 'text-clay' : 'text-faint'}`}>{c.count}</span>}
              {!ready && <span aria-hidden="true"
                className={`absolute inset-x-0 -bottom-px h-[2px] origin-center rounded-full bg-ink ${on ? 'scale-x-100' : 'scale-x-0'}`} />}
            </Link>
          </li>
        );
      })}
      <span ref={bar} aria-hidden="true"
        className={`pointer-events-none absolute -bottom-px left-0 h-[2px] w-px origin-left rounded-full bg-ink ${ready ? 'transition-[translate,scale,transform,opacity] duration-300 ease-(--ease-enter) motion-reduce:transition-none' : 'opacity-0'}`} />
    </ul>
  );
}
