import Link from 'next/link';
import { useId } from 'react';

import { Costura, Marca } from './Tecido';

/**
 * A etiqueta de tecido da Mikma, a peça central destas telas: com a marca e
 * os dados da malha (verdadeiros, os mesmos da loja) e, no fim, com o nome
 * da cliente bordado. As pontas são dobradas e costuradas, como numa
 * etiqueta de verdade. Decorativa: o que ela diz também está no texto da
 * página (o leitor de tela ouve o recado "Pronto, Maria").
 */

export interface Final {
  nome: string;
  desde: Date | null;
}

function Pontas() {
  return (
    <>
      <span aria-hidden="true" className="aut-etiqueta-ponta" data-lado="cima">
        <Costura />
      </span>
      <span aria-hidden="true" className="aut-etiqueta-ponta" data-lado="baixo">
        <Costura />
      </span>
    </>
  );
}

const MES = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });

/** "dezembro de 2026" */
function mesEAno(d: Date) {
  return MES.format(d);
}

/** Primeiro nome, como vai bordado (até 14 letras). */
export function primeiroNome(nome: string) {
  return nome.trim().split(/\s+/)[0]?.slice(0, 14) ?? '';
}

/** O nome bordado: contorno costurado primeiro, depois o enchimento em ponto cetim. */
function Bordado({ nome }: { nome: string }) {
  const id = useId();
  const tamanho = Math.max(30, Math.min(62, (62 * 6) / Math.max(nome.length, 1)));
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 260 92" className="aut-bordado w-full">
      <defs>
        <pattern id={id} width="3.2" height="3.2" patternUnits="userSpaceOnUse" patternTransform="rotate(-52)">
          <rect width="3.2" height="3.2" className="aut-cetim-base" />
          <rect width="1.1" height="3.2" className="aut-cetim-fio" opacity="0.55" />
        </pattern>
      </defs>
      <text x="130" y="64" textAnchor="middle" fontSize={tamanho} fill={`url(#${id})`}>
        {nome}
      </text>
    </svg>
  );
}

/** Etiqueta pendurada na dobra do topo (celular): leva a marca e volta à loja. */
export function EtiquetaPendurada() {
  return (
    <Link href="/" className="aut-etiqueta aut-etiqueta-pendurada block" aria-label="Mikma Lençóis, voltar à loja">
      <Pontas />
      <Marca />
    </Link>
  );
}

/** Etiqueta grande costurada no tecido (computador). */
export function EtiquetaGrande({ final }: { final: Final | null }) {
  return (
    <div aria-hidden="true" className="aut-etiqueta aut-etiqueta-grande">
      <Pontas />
      {final ? <ConteudoFinal final={final} /> : <ConteudoMarca />}
    </div>
  );
}

/** Etiqueta do fim no celular: entra no lugar do formulário. */
export function EtiquetaFinal({ final }: { final: Final }) {
  return (
    <div aria-hidden="true" className="aut-etiqueta aut-etiqueta-final lg:hidden">
      <Pontas />
      <ConteudoFinal final={final} />
    </div>
  );
}

function ConteudoMarca() {
  return (
    <>
      <Marca className="mt-6" />
      <p className="aut-etiqueta-dados">
        Malha 100% algodão
        <br />
        Feita em Blumenau, SC
        <br />
        Lave antes do primeiro uso
      </p>
    </>
  );
}

function ConteudoFinal({ final }: { final: Final }) {
  return (
    <>
      <Marca className="w-[46%]" />
      <div className="mt-5 w-full">
        <Bordado nome={primeiroNome(final.nome) || 'Você'} />
      </div>
      <p className="aut-etiqueta-dados mt-3! w-full">
        {final.desde ? <>Cliente desde {mesEAno(final.desde)}</> : 'Cliente Mikma'}
      </p>
    </>
  );
}

/**
 * O e-mail digitado vira uma etiquetinha costurada nas pontas (passos da
 * senha, do nome e do link enviado), com "Trocar" para voltar ao e-mail.
 */
export function EtiquetaEmail({ email, rotulo, onTrocar }: { email: string; rotulo: string; onTrocar?: () => void }) {
  return (
    <div className="aut-etiqueta aut-etiqueta-email mb-7 max-w-full self-start" data-sem-botao={!onTrocar || undefined}>
      <svg aria-hidden="true" className="aut-costura" data-lado="esquerda" width="2" height="100%">
        <line x1="1" y1="0" x2="1" y2="100%" />
      </svg>
      <p className="min-w-0 flex-1 py-1 text-[15px] leading-snug">
        <span className="sr-only">{rotulo} </span>
        <span className="font-normal break-all text-ink">{email}</span>
      </p>
      {onTrocar && (
        <button type="button" onClick={onTrocar} className="aut-link mr-6 shrink-0 px-1 text-[14px]">
          Trocar<span className="sr-only"> o e-mail</span>
        </button>
      )}
      <svg aria-hidden="true" className="aut-costura" data-lado="direita" width="2" height="100%">
        <line x1="1" y1="0" x2="1" y2="100%" />
      </svg>
    </div>
  );
}
