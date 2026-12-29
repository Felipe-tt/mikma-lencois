'use client';
import Link from 'next/link';
import { createContext, useContext, useRef, useState } from 'react';

import { Etiqueta, type Final } from './Etiqueta';
import { useCena } from './ligarCena';
import { useTeclado } from './teclado';

/**
 * A composição de todas as telas de conta (entrar, criar conta, senha nova,
 * confirmações): um lençol de malha com a etiqueta da marca costurada na
 * barra e o formulário direto no pano. Celular: etiqueta em cima; de lado no
 * computador. É a mesma do primeiro ao último passo; só o conteúdo troca.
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
      <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="aut-link aut-link-no-texto">
        Fale com a gente no WhatsApp
      </a>
    </p>
  );
}

export function Moldura({
  children,
  passo,
  nome = '',
  comErro = false,
  final = null,
  breve = false,
  parada = false,
}: {
  children: React.ReactNode;
  passo: string;
  /** Nome para bordar na etiqueta (digitado agora ou vindo da conta). Nunca o e-mail. */
  nome?: string;
  /** Erro num campo: a linha afrouxa. */
  comErro?: boolean;
  final?: Final | null;
  /** No fim, a versão curta (quem só entrou de novo). */
  breve?: boolean;
  /** Só o quadro parado, sem a cena (enquanto a rota carrega). */
  parada?: boolean;
}) {
  const pagina = useRef<HTMLDivElement>(null);
  const [primeiro] = useState(passo);
  const [andou, setAndou] = useState(false);
  if (passo !== primeiro && !andou) setAndou(true);
  const ouvir = useCena(pagina, { passo: final ? 'fim' : passo, nome: final?.nome ?? nome, comErro, breve }, parada);
  useTeclado(pagina);
  return (
    <div
      ref={pagina}
      className="aut-pagina"
      data-passo={final ? 'fim' : passo}
      data-com-nome={final || nome || passo === 'nome' ? '' : undefined}
      data-final={final ? '' : undefined}
      data-breve={final && breve ? '' : undefined}
      data-andou={andou || final ? '' : undefined}
      {...ouvir}
    >
      <div aria-hidden="true" className="aut-tecido" />
      <div className="aut-barra">
        <Link href="/" className="aut-link">
          Voltar para a loja
        </Link>
      </div>
      <Etiqueta final={final} />
      <div className="aut-forma">
        <div key={final ? 'fim' : passo} className="aut-passo">
          {children}
        </div>
        <LinhaDeAjuda />
      </div>
    </div>
  );
}
