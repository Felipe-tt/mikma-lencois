import { useId } from 'react';

/**
 * Peças desenhadas das telas de conta: costura reta, a lua da marca e o
 * logo vetorial. Todas decorativas (aria-hidden), menos o logo, que tem nome.
 */

/** Costura de máquina reta (tracejado), na horizontal ou na vertical. */
export function Costura({ vertical = false, className = '' }: { vertical?: boolean; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" className={`aut-costura ${className}`} width="100%" height="100%">
      {vertical ? <line x1="1" y1="0" x2="1" y2="100%" /> : <line x1="0" y1="1" x2="100%" y2="1" />}
    </svg>
  );
}

/** Lua crescente da marca (a mesma do logo-moon), desenhada para crescer sem borrar. */
export function Lua({ className }: { className: string }) {
  const id = useId();
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 100 100" className={className}>
      <defs>
        <mask id={id}>
          <rect width="100" height="100" fill="#fff" />
          <circle cx="66" cy="36" r="39" fill="#000" />
        </mask>
      </defs>
      <g mask={`url(#${id})`}>
        <circle cx="50" cy="50" r="47" fill="currentColor" />
        <circle cx="22" cy="58" r="7" className="aut-lua-mancha" />
        <circle cx="34" cy="80" r="5" className="aut-lua-mancha" />
        <circle cx="16" cy="40" r="3.5" className="aut-lua-mancha" />
        <circle cx="48" cy="88" r="3" className="aut-lua-mancha" />
      </g>
    </svg>
  );
}

/** Logo da Mikma em vetor (public/brand/mikma-*.svg), na cor do tema e com a estrela em clay. */
export function Marca({ className = '', label }: { className?: string; label?: string }) {
  return label ? (
    <span role="img" aria-label={label} className={`aut-marca ${className}`} />
  ) : (
    <span aria-hidden="true" className={`aut-marca ${className}`} />
  );
}
