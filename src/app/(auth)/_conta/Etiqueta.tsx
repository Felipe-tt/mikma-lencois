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

/**
 * O nome bordado, em três tempos: a agulha passa o contorno ponto a ponto
 * (o tracejado vai aparecendo atrás de uma máscara que segue as letras), o
 * enchimento em ponto cetim cobre as letras da esquerda para a direita e um
 * brilho de linha passa uma vez. Com menos movimento, já aparece pronto.
 */
function Bordado({ nome }: { nome: string }) {
  const id = useId();
  const tamanho = Math.max(34, Math.min(80, (76 * 6) / Math.max(nome.length, 1)));
  const texto = { x: 150, y: 74, textAnchor: 'middle' as const, fontSize: tamanho };
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 300 100" className="aut-bordado w-full">
      <defs>
        <pattern id={`${id}c`} width="2.6" height="2.6" patternUnits="userSpaceOnUse" patternTransform="rotate(-50)">
          <rect width="2.6" height="2.6" className="aut-cetim-base" />
          <rect width="0.9" height="2.6" className="aut-cetim-fio" />
          <rect x="1.7" width="0.35" height="2.6" className="aut-cetim-luz" />
        </pattern>
        <linearGradient id={`${id}b`} x1="0" x2="1" y1="0" y2="0.3">
          <stop offset="0" stopColor="#fff6e8" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff6e8" stopOpacity="0.6" />
          <stop offset="1" stopColor="#fff6e8" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${id}t`}>
          <text {...texto}>{nome}</text>
        </clipPath>
        <mask id={`${id}m`} maskUnits="userSpaceOnUse" x="0" y="0" width="300" height="100">
          <text {...texto} className="aut-bordado-agulha">
            {nome}
          </text>
        </mask>
      </defs>
      <text {...texto} className="aut-bordado-cetim" fill={`url(#${id}c)`}>
        {nome}
      </text>
      <text {...texto} className="aut-bordado-ponto" mask={`url(#${id}m)`}>
        {nome}
      </text>
      <g clipPath={`url(#${id}t)`}>
        <rect x="-160" y="0" width="160" height="100" className="aut-bordado-brilho" fill={`url(#${id}b)`} />
      </g>
    </svg>
  );
}

/** A costura que fecha em volta da etiqueta quando o nome fica pronto. */
function Pesponto() {
  const id = useId();
  return (
    <svg aria-hidden="true" focusable="false" className="aut-pesponto" viewBox="0 0 100 100" preserveAspectRatio="none">
      <defs>
        <mask id={id} maskUnits="userSpaceOnUse" x="-5" y="-5" width="110" height="110">
          <rect x="0" y="0" width="100" height="100" pathLength="100" className="aut-pesponto-revela" />
        </mask>
      </defs>
      <rect x="0" y="0" width="100" height="100" className="aut-pesponto-linha" mask={`url(#${id})`} />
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
        <span>Malha 100% algodão</span>
        <span>Feita em Blumenau, SC</span>
        <small>Lave antes do primeiro uso</small>
      </p>
    </>
  );
}

function ConteudoFinal({ final }: { final: Final }) {
  return (
    <>
      <Pesponto />
      <Marca className="w-[46%]" />
      <div className="mt-4 w-full">
        <Bordado nome={primeiroNome(final.nome) || 'Você'} />
      </div>
      <p className="aut-etiqueta-dados aut-etiqueta-desde mt-2! w-full">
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
