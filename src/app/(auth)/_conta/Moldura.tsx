'use client';
import Link from 'next/link';
import { createContext, useContext, useEffect, useRef } from 'react';

import { EtiquetaGrande, EtiquetaPendurada, type Final } from './Etiqueta';
import { Costura, Lua, Marca } from './Tecido';

/**
 * A composição de todas as telas de conta (entrar, criar conta, senha nova,
 * confirmações). Celular: a barra do lençol no topo, com a etiqueta da
 * marca pendurada na dobra, e o formulário logo abaixo, sem cartão. Desktop:
 * o formulário à esquerda e, à direita, a malha vista de perto com a
 * etiqueta grande costurada nela. Quando a conta abre, a etiqueta ganha o
 * nome da cliente (`final`).
 */

const Ajuda = createContext<string | null>(null);

/** O link do WhatsApp da loja vem do layout (servidor, configurações em cache). */
export function AjudaProvider({ whatsapp, children }: { whatsapp: string | null; children: React.ReactNode }) {
  return <Ajuda value={whatsapp}>{children}</Ajuda>;
}

function LinhaDeAjuda() {
  const whatsapp = useContext(Ajuda);
  if (!whatsapp) return null;
  return (
    <p className="aut-ajuda">
      Precisa de ajuda?{' '}
      <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="aut-link">
        Fale com a gente no WhatsApp
      </a>
    </p>
  );
}

/**
 * Luz suave que acompanha o mouse sobre a malha. Só desloca um disco de luz
 * (transform), no máximo uma vez por quadro; desligada no toque e com menos
 * movimento (o CSS esconde o disco e aqui nem escuta o mouse).
 */
function useLuzQueSegue() {
  const luz = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = luz.current;
    const tecido = el?.parentElement;
    if (!el || !tecido) return;
    const mouse = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    if (!mouse.matches) return;
    let quadro = 0;
    let x = 0;
    let y = 0;
    const desenha = () => {
      quadro = 0;
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      el.dataset.ligada = '';
    };
    const segue = (e: PointerEvent) => {
      const r = tecido.getBoundingClientRect();
      x = e.clientX - r.left;
      y = e.clientY - r.top;
      if (!quadro) quadro = requestAnimationFrame(desenha);
    };
    const apaga = () => delete el.dataset.ligada;
    window.addEventListener('pointermove', segue, { passive: true });
    document.documentElement.addEventListener('pointerleave', apaga);
    return () => {
      cancelAnimationFrame(quadro);
      window.removeEventListener('pointermove', segue);
      document.documentElement.removeEventListener('pointerleave', apaga);
    };
  }, []);
  return luz;
}

export function Moldura({
  children,
  final = null,
  breve = false,
}: {
  children: React.ReactNode;
  final?: Final | null;
  /** No fim, a versão curta do bordado (quem só entrou de novo). */
  breve?: boolean;
}) {
  const luz = useLuzQueSegue();
  return (
    <div className="aut-pagina" data-final={final ? '' : undefined} data-breve={final && breve ? '' : undefined}>
      <div className="aut-coluna">
        {/* Celular: a barra do lençol. */}
        <div className="aut-bainha lg:hidden">
          <Costura className="aut-bainha-costura" />
          <Link href="/" className="aut-link absolute top-[calc(0.75rem+env(safe-area-inset-top))] right-5 text-[14px]">
            Voltar para a loja
          </Link>
          {!final && <EtiquetaPendurada />}
        </div>
        <Lua className="aut-lua-celular" />

        {/* Desktop: logo e volta, no alto da coluna. */}
        <div className="mx-[clamp(3rem,11vw,10rem)] hidden items-center justify-between pt-9 lg:flex">
          <Link href="/" aria-label="Mikma Lençóis, voltar à loja" className="block w-[7.5rem]">
            <Marca />
          </Link>
          <Link href="/" className="aut-link text-[14px]">
            Voltar para a loja
          </Link>
        </div>

        <div className="aut-conteudo pt-[6.5rem] lg:pt-0">
          {children}
          <LinhaDeAjuda />
        </div>

        <p className="aut-rodape">
          <span>Mikma Lençóis</span>
          <span>Malha feita em Blumenau, SC</span>
        </p>
      </div>

      <div aria-hidden="true" className="aut-tecido">
        <div ref={luz} className="aut-luz" />
        <Costura vertical className="aut-tecido-costura" />
        <Lua className="aut-lua" />
        <EtiquetaGrande final={final} />
      </div>
    </div>
  );
}
