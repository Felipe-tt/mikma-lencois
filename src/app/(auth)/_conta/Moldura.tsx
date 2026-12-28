'use client';
import Link from 'next/link';
import { createContext, useContext } from 'react';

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

export function Moldura({ children, final = null }: { children: React.ReactNode; final?: Final | null }) {
  return (
    <div className="aut-pagina">
      <div className="aut-coluna">
        {/* Celular: a barra do lençol. */}
        <div className="aut-bainha lg:hidden">
          <Costura className="aut-bainha-costura" />
          <Link
            href="/"
            className="aut-link absolute top-[calc(0.75rem+env(safe-area-inset-top))] right-5 text-[14px]"
          >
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

        <div className="aut-conteudo pt-[4.75rem] lg:pt-0">
          {children}
          <LinhaDeAjuda />
        </div>
      </div>

      <div aria-hidden="true" className="aut-tecido">
        <Costura vertical className="aut-tecido-costura" />
        <Lua className="aut-lua" />
        <EtiquetaGrande final={final} />
      </div>
    </div>
  );
}
