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
    <div
      aria-busy={loading || undefined}
      className={`transition-opacity ${loading ? 'pointer-events-none opacity-45 duration-150 ease-out' : 'duration-200 ease-in'}`}
    >
      <span role="status" className="sr-only">
        {loading ? 'Carregando produtos' : ''}
      </span>
      {children}
    </div>
  );
}

function onlyPageChanged(to: URL) {
  const here = new URLSearchParams(window.location.search);
  const next = new URLSearchParams(to.search);
  here.delete('pagina');
  next.delete('pagina');
  here.sort();
  next.sort();
  return here.toString() === next.toString();
}

/** Texto do "Ver mais produtos": vira "Carregando…" com o toque, sem o botão mudar de largura. */
export function LoadMoreLabel() {
  const { pending } = useLinkStatus();
  return (
    <span className="grid">
      <span className={`col-start-1 row-start-1 ${pending ? 'invisible' : ''}`}>Ver mais produtos</span>
      <span
        aria-hidden={!pending}
        className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 ${pending ? '' : 'invisible'}`}
      >
        <span className="spinner-dark" aria-hidden="true" />
        Carregando…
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
export function CategoryTabs({
  items,
  showCount,
}: {
  items: Array<{ name: string; href: string; count: number; on: boolean }>;
  showCount: boolean;
}) {
  const serverOn = items.find(i => i.on)?.name ?? null;
  // A aba marca no toque, sem esperar a página nova chegar. Quando a página
  // muda (chegou a categoria tocada ou a pessoa voltou pelo navegador), vale
  // a do servidor: antes o toque ficava guardado e, ao voltar para a aba de
  // onde ele saiu, o traço continuava na que tinha sido tocada.
  const [picked, setPicked] = useState<string | null>(null);
  const [lastServer, setLastServer] = useState(serverOn);
  if (serverOn !== lastServer) {
    setLastServer(serverOn);
    setPicked(null);
  }
  const active = picked ?? serverOn;
  const list = useRef<HTMLUListElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const ul = list.current,
      el = bar.current;
    if (!ul || !el) return;
    const place = () => {
      // A aba tocada vale mais que a marcada pelo servidor (ainda a antiga).
      const link =
        ul.querySelector<HTMLElement>('[data-picked]') ?? ul.querySelector<HTMLElement>('[aria-current="page"]');
      if (!link) {
        el.style.opacity = '0';
        return;
      }
      el.style.opacity = '1';
      el.style.transform = `translateX(${link.offsetLeft}px) scaleX(${link.offsetWidth})`;
    };
    // Só pelo observador: a primeira chamada vem no mesmo quadro, depois do
    // cálculo normal da página e antes de pintar. Medir direto aqui obrigava o
    // celular a calcular a página toda no meio da abertura (47 ms num fraco).
    const ro = new ResizeObserver(() => {
      place();
      setReady(true);
    });
    ro.observe(ul);
    return () => ro.disconnect();
  }, [active]);

  function choose(e: React.MouseEvent<HTMLAnchorElement>, name: string) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    setPicked(name);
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
            <Link
              href={c.href}
              scroll={false}
              onClick={e => choose(e, c.name)}
              aria-current={c.on ? 'page' : undefined}
              data-picked={on && !c.on ? '' : undefined}
              className={`relative flex items-center gap-1.5 text-[13.5px] whitespace-nowrap transition-colors duration-200 ${on ? 'font-semibold text-ink' : 'text-mid hover:text-ink'}`}
            >
              {c.name}
              {showCount && (
                <span className={`tabular-nums text-[10.5px] ${on ? 'text-clay' : 'text-faint'}`}>{c.count}</span>
              )}
              {!ready && (
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 -bottom-px h-[2px] origin-center rounded-full bg-ink ${on ? 'scale-x-100' : 'scale-x-0'}`}
                />
              )}
            </Link>
          </li>
        );
      })}
      <span
        ref={bar}
        aria-hidden="true"
        className={`pointer-events-none absolute -bottom-px left-0 h-[2px] w-px origin-left rounded-full bg-ink ${ready ? 'transition-[translate,scale,transform,opacity] duration-300 ease-(--ease-enter) motion-reduce:transition-none' : 'opacity-0'}`}
      />
    </ul>
  );
}

/**
 * Filtro de tamanho (a cama desenhada na proporção de cada um). O cartão
 * tocado marca na hora, como as abas: antes o "Casal" só ficava escuro
 * quando a lista nova chegava, e no 4G o toque parecia não ter pegado.
 * Sem JavaScript, é um link comum e marca quando a página chega.
 */
export function SizeFilter({
  items,
}: {
  items: Array<{ label: string; href: string; on: boolean; widthCm?: number; pillows?: 1 | 2; caption: string }>;
}) {
  const serverOn = items.find(i => i.on)?.label ?? null;
  // A lista nova chegou (ou a pessoa voltou pelo navegador): vale a do servidor.
  const [picked, setPicked] = useState<string | null>(null);
  const [lastServer, setLastServer] = useState(serverOn);
  if (serverOn !== lastServer) {
    setLastServer(serverOn);
    setPicked(null);
  }
  const active = picked ?? serverOn;

  function choose(e: React.MouseEvent<HTMLAnchorElement>, label: string) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    setPicked(label);
  }

  return (
    <ul className="flex w-max gap-2.5">
      {items.map(sz => {
        const on = active === sz.label;
        return (
          <li key={sz.label}>
            <Link
              href={sz.href}
              scroll={false}
              onClick={e => choose(e, sz.label)}
              aria-current={sz.on ? 'page' : undefined}
              className={`border group flex h-[5.4rem] w-[5.6rem] flex-col items-center justify-end gap-1.5 rounded-2xl px-2 pt-3 pb-2.5 transition-[border-color,background-color,box-shadow,scale] duration-200 active:scale-[0.97] active:duration-100 ${on ? 'border-ink bg-warm shadow-[0_6px_18px_-10px_rgba(40,24,12,0.45)]' : 'border-mist bg-paper hover:border-mist-d hover:bg-warm/50'}`}
            >
              <span className="flex h-7 items-end">
                {sz.widthCm ? (
                  <BedGlyph widthCm={sz.widthCm} pillows={sz.pillows ?? 2} on={on} />
                ) : (
                  <AllBedsGlyph on={on} />
                )}
              </span>
              <span className={`text-[12.5px] leading-none text-ink ${on ? 'font-semibold' : ''}`}>{sz.label}</span>
              <span className="tabular-nums text-[10px] leading-none text-faint">{sz.caption}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Colchão visto de cima, largura proporcional à medida (King é a maior). */
function BedGlyph({ widthCm, pillows, on }: { widthCm: number; pillows: 1 | 2; on: boolean }) {
  // Berço ~14 px, King ~42 px: a diferença entre os tamanhos aparece.
  const w = Math.round(14 + ((Math.min(Math.max(widthCm, 70), 200) - 70) / 130) * 28);
  const h = 26;
  const pw = pillows === 1 ? w - 8 : (w - 10) / 2;
  return (
    <svg
      aria-hidden="true"
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className={`transition-colors duration-200 ${on ? 'text-clay' : 'text-mid group-hover:text-ink'}`}
    >
      <rect
        x="0.75"
        y="0.75"
        width={w - 1.5}
        height={h - 1.5}
        rx="3"
        fill="currentColor"
        fillOpacity={on ? 0.12 : 0.06}
        stroke="currentColor"
        strokeWidth="1.5"
      />
      {Array.from({ length: pillows }).map((_, i) => (
        <rect
          key={i}
          x={4 + i * (pw + 2)}
          y="3.5"
          width={pw}
          height="5"
          rx="1.6"
          fill="currentColor"
          fillOpacity="0.55"
        />
      ))}
      <path d={`M3 12.5H${w - 3}`} stroke="currentColor" strokeWidth="1" strokeOpacity="0.45" />
    </svg>
  );
}

/**
 * "Todos": três camas vistas de cima, do mesmo comprimento e larguras
 * diferentes, cada uma com o travesseiro. Antes eram três retângulos de
 * alturas diferentes, que pareciam um gráfico de barras.
 */
function AllBedsGlyph({ on }: { on: boolean }) {
  const beds = [
    { x: 0.75, w: 9 },
    { x: 12.25, w: 12 },
    { x: 26.75, w: 15 },
  ];
  return (
    <svg
      aria-hidden="true"
      width="42"
      height="26"
      viewBox="0 0 42 26"
      className={`transition-colors duration-200 ${on ? 'text-clay' : 'text-mid group-hover:text-ink'}`}
    >
      {beds.map(b => (
        <g key={b.x}>
          <rect
            x={b.x}
            y="0.75"
            width={b.w - 1.5}
            height="24.5"
            rx="2.5"
            fill="currentColor"
            fillOpacity={on ? 0.12 : 0.06}
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <rect x={b.x + 2.25} y="3.5" width={b.w - 6} height="4.5" rx="1.4" fill="currentColor" fillOpacity="0.55" />
          <path
            d={`M${b.x + 2.25} 12.5H${b.x + b.w - 3.75}`}
            stroke="currentColor"
            strokeWidth="1"
            strokeOpacity="0.45"
          />
        </g>
      ))}
    </svg>
  );
}
