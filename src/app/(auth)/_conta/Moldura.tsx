'use client';
import Link from 'next/link';
import { createContext, useContext, useRef, useState } from 'react';

import { Etiqueta } from './Etiqueta';
import { Troca, useCena } from './ligarCena';
import { useSemPulo, useTeclado } from './teclado';

/**
 * A composição de todas as telas de conta (entrar, criar conta, senha nova,
 * confirmações): um lençol de malha com a etiqueta da marca costurada
 * nele e o formulário direto no pano. Celular: etiqueta em cima; ao lado no
 * computador. É a mesma do primeiro ao último passo; só o conteúdo troca.
 */

const Ajuda = createContext<string | null>(null);

/** O link do WhatsApp da loja vem do layout (servidor, configurações em cache). */
export function AjudaProvider({ whatsapp, children }: { whatsapp: string | null; children: React.ReactNode }) {
  return <Ajuda value={whatsapp}>{children}</Ajuda>;
}

function LinkDeAjuda() {
  const whatsapp = useContext(Ajuda);
  if (!whatsapp) return null;
  return (
    <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="aut-link aut-ajuda">
      Ajuda no WhatsApp
    </a>
  );
}

export function Moldura({
  children,
  passo,
  breve = false,
  parada = false,
}: {
  children: React.ReactNode;
  passo: string;
  /** No fim, a versão curta (quem só entrou de novo). */
  breve?: boolean;
  /** Só o quadro parado, sem a cena (enquanto a rota carrega). */
  parada?: boolean;
}) {
  const pagina = useRef<HTMLDivElement>(null);
  const [primeiro] = useState(passo);
  const [andou, setAndou] = useState(false);
  if (passo !== primeiro && !andou) setAndou(true);
  const direto = passo === 'fim' && breve;
  const { antes, depois } = useCena(pagina, parada);
  useTeclado(pagina);
  useSemPulo(pagina, passo);
  return (
    <div
      ref={pagina}
      className="aut-pagina"
      data-passo={passo}
      data-breve={direto ? '' : undefined}
      data-andou={andou ? '' : undefined}
    >
      <div aria-hidden="true" className="aut-tecido" />
      <div className="aut-barra">
        <Link href="/" className="aut-link">
          Voltar para a loja
        </Link>
        <LinkDeAjuda />
      </div>
      <Etiqueta />
      <div className="aut-forma">
        <Troca passo={passo} direto={direto} antes={antes} depois={depois}>
          <div key={passo} className="aut-passo">
            {children}
          </div>
        </Troca>
      </div>
    </div>
  );
}
