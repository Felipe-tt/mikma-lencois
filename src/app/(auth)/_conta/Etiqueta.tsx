import { primeiroNome } from './primeiroNome';

/**
 * A etiqueta de tecido da Mikma, a peça central destas telas: o logo e os
 * dados da malha (verdadeiros, os mesmos da loja) e, quando há nome, o nome
 * da cliente bordado pela cena (_conta/cena). Decorativa: o que ela diz
 * também está no texto da página.
 */
export interface Final {
  nome: string;
  /** Embaixo do nome: boas-vindas ou "Cliente desde ...". */
  linha: string;
}

export function Etiqueta({ final }: { final: Final | null }) {
  return (
    <div aria-hidden="true" className="aut-etiqueta">
      <div className="aut-corpo">
        <span className="aut-logo aut-logo-guia" />
        <span className="aut-logo aut-logo-impresso" />
        {final && <p className="aut-nome-impresso">{primeiroNome(final.nome)}</p>}
        <p className="aut-dados">
          <span>Malha 100% algodão</span>
          <span>Feita em Blumenau, SC</span>
        </p>
        <p className="aut-dito">{final?.linha}</p>
        <span className="aut-vies" data-lado="cima" />
        <span className="aut-vies" data-lado="baixo" />
        <span className="aut-trama" />
      </div>
    </div>
  );
}
