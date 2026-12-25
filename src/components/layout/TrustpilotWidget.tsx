'use client';

import { useEffect, useRef } from 'react';

/** Perfil da loja no Trustpilot (conta empresarial, plano grátis). */
const BUSINESS_UNIT = '6b16e5d7f21a16086d870e7e';
const REVIEW_COLLECTOR = '56278e9abfbbba0bdcd568bc';
const SCRIPT = 'https://widget.trustpilot.com/bootstrap/v5/tp.widget.bootstrap.min.js';

declare global {
  interface Window {
    Trustpilot?: { loadFromElement: (el: HTMLElement, force?: boolean) => void };
  }
}

/**
 * Widget oficial do Trustpilot ("Avalie-nos"), código do próprio painel do
 * Trustpilot. O script só carrega quando o rodapé chega perto da tela, e
 * sem ele fica o link para a página da loja no Trustpilot.
 */
export function TrustpilotWidget() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const load = () => window.Trustpilot?.loadFromElement(el, true);
    const io = new IntersectionObserver(
      entries => {
        if (!entries.some(e => e.isIntersecting)) return;
        io.disconnect();
        if (window.Trustpilot) {
          load();
          return;
        }
        const s = document.createElement('script');
        s.src = SCRIPT;
        s.async = true;
        s.onload = load;
        document.head.appendChild(s);
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // 240px: mais estreito, o botão do Trustpilot quebra em duas linhas em
  // alguns celulares (fonte mais larga) e é cortado na altura de 40px.
  return (
    <div
      ref={ref}
      className="flex h-10 w-[240px] items-center justify-center"
      data-locale="pt-BR"
      data-template-id={REVIEW_COLLECTOR}
      data-businessunit-id={BUSINESS_UNIT}
      data-style-height="40px"
      data-style-width="100%"
      data-theme="dark"
    >
      <a
        href="https://br.trustpilot.com/review/mikma.com.br"
        target="_blank"
        rel="noopener noreferrer"
        className="relative text-[13px] text-paper/70 underline underline-offset-4 after:absolute after:-inset-x-2 after:-inset-y-3 hover:text-paper"
      >
        Avalie a Mikma no Trustpilot
      </a>
    </div>
  );
}
