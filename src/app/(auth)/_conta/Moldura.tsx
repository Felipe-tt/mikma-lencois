'use client';
import { createContext, useContext, useRef, useState } from 'react';

import { WhatsAppIcon } from '@/components/contact/WhatsApp';
import { IconArrowLeft } from '@/components/ui/Icon';

import { Etiqueta } from './Etiqueta';
import { FIM_DA_MOLDURA } from './fimDaMoldura';
import { Troca, useCena } from './ligarCena';
import { LinkParaLoja } from './LinkParaLoja';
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
    <a
      href={whatsapp}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Ajuda no WhatsApp"
      title="Ajuda no WhatsApp"
      className="aut-canto aut-ajuda"
    >
      <WhatsAppIcon size={26} />
    </a>
  );
}

export function Moldura({
  children,
  passo,
  parada = false,
  onVoltar,
}: {
  children: React.ReactNode;
  passo: string;
  /** Só o quadro parado, sem a cena (enquanto a rota carrega). */
  parada?: boolean;
  /** Passo anterior; sem ele a seta leva para a loja. */
  onVoltar?: () => void;
}) {
  const pagina = useRef<HTMLDivElement>(null);
  const [primeiro] = useState(passo);
  const [andou, setAndou] = useState(false);
  if (passo !== primeiro && !andou) setAndou(true);
  const { antes, depois } = useCena(pagina, parada);
  useTeclado(pagina);
  useSemPulo(pagina, passo);
  return (
    <div ref={pagina} className="aut-pagina" data-passo={passo} data-andou={andou ? '' : undefined}>
      <div aria-hidden="true" className="aut-tecido" />
      <div className="aut-barra">
        {onVoltar ? (
          <button type="button" onClick={onVoltar} aria-label="Voltar" title="Voltar" className="aut-canto">
            <IconArrowLeft size={24} strokeWidth={1.8} aria-hidden="true" />
          </button>
        ) : (
          <LinkParaLoja href="/" aria-label="Voltar para a loja" title="Voltar para a loja" className="aut-canto">
            <IconArrowLeft size={24} strokeWidth={1.8} aria-hidden="true" />
          </LinkParaLoja>
        )}
        <LinkDeAjuda />
      </div>
      <Etiqueta />
      <div className="aut-forma">
        <Troca passo={passo} antes={antes} depois={depois}>
          <div key={passo} className="aut-passo">
            {children}
          </div>
        </Troca>
      </div>
      <span id={FIM_DA_MOLDURA} hidden />
    </div>
  );
}
