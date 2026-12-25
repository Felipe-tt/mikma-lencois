'use client';
import { useEffect, useRef } from 'react';

/**
 * "Nesta página" das políticas: a seção que está sendo lida fica marcada
 * (texto escuro e o traço terracota, o mesmo do menu "Políticas" logo
 * acima) e acompanha a leitura. Antes a lista era só de links, igual do
 * começo ao fim, e num texto longo como a Privacidade não dava para saber
 * em que parte se estava.
 *
 * Chrome 140+ marca sozinho (scroll-target-group e :target-current); nos
 * outros, um IntersectionObserver põe data-current. Nos dois, aria-current
 * diz ao leitor de tela qual é a seção atual.
 *
 * O toque leva até a seção rolando (direto, com "menos movimento") e põe o
 * foco nela, para o Tab seguir dali.
 */
export function LegalToc({ sections }: { sections: Array<{ id: string; title: string }> }) {
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const ol = list.current;
    if (!ol) return;
    const links = [...ol.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')];
    // Com o :target-current do navegador, data-current fica de fora: os
    // dois juntos marcavam duas seções enquanto a rolagem não parava.
    const native = CSS.supports('scroll-target-group: auto');
    const mark = (id: string | null) => {
      for (const a of links) {
        const on = a.hash === `#${id}`;
        if (!native) a.toggleAttribute('data-current', on);
        if (on) a.setAttribute('aria-current', 'location');
        else a.removeAttribute('aria-current');
      }
    };

    if (native) {
      const sync = () => mark(ol.querySelector<HTMLAnchorElement>('a:target-current')?.hash.slice(1) ?? null);
      sync();
      document.addEventListener('scrollend', sync);
      return () => document.removeEventListener('scrollend', sync);
    }

    // Faixa no meio da tela: a seção que passa por ela é a que está sendo lida.
    const targets = links.map(a => document.getElementById(a.hash.slice(1))).filter((el): el is HTMLElement => !!el);
    const io = new IntersectionObserver(
      entries => {
        for (const e of entries) if (e.isIntersecting) mark(e.target.id);
      },
      { rootMargin: '-35% 0px -60% 0px' },
    );
    targets.forEach(t => io.observe(t));
    return () => io.disconnect();
  }, []);

  function go(e: React.MouseEvent<HTMLAnchorElement>, id: string) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
    history.replaceState(history.state, '', `#${id}`);
  }

  return (
    <ol ref={list} className="flex flex-col text-[13px] leading-snug [scroll-target-group:auto]">
      {sections.map(s => (
        <li key={s.id}>
          <a
            href={`#${s.id}`}
            onClick={e => go(e, s.id)}
            className="block border-l-2 border-transparent py-1 pl-3 text-mid transition-colors duration-200 ease-out hover:text-ink [&:is(:target-current,[data-current])]:border-clay [&:is(:target-current,[data-current])]:text-ink"
          >
            {s.title}
          </a>
        </li>
      ))}
    </ol>
  );
}
