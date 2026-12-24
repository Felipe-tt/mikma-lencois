import type { ReactNode } from 'react';

/**
 * Texto de botão do painel que vira "Salvando…" sem o botão mudar de
 * largura. Os dois textos ficam na mesma célula e o botão fica com a largura
 * do maior; só o atual aparece. Antes "Aprovar" virava "Aprovando…" e
 * empurrava o "Recusar" ao lado bem debaixo do dedo.
 *
 * `spinner`: "light" em botão escuro, "dark" em botão claro, "none" sem giro.
 */
export function BusyLabel({ busy, idle, busyText, spinner = 'none' }: {
  busy: boolean; idle: ReactNode; busyText: string; spinner?: 'light' | 'dark' | 'none';
}) {
  return (
    <span className="inline-grid place-items-center">
      <span className={`col-start-1 row-start-1 inline-flex items-center gap-1.5 ${busy ? 'invisible' : ''}`}>{idle}</span>
      <span aria-hidden={!busy || undefined} className={`col-start-1 row-start-1 inline-flex items-center gap-2 whitespace-nowrap ${busy ? '' : 'invisible'}`}>
        {/* O lugar do giro existe sempre (a largura não muda); o giro em si só
            quando está ocupado (a regra de botão ocupado procura por ele). */}
        {spinner !== 'none' && <span aria-hidden="true" className={`${busy ? (spinner === 'dark' ? 'spinner-dark' : 'spinner') : 'inline-block'} h-3.5 w-3.5 shrink-0`} />}
        {busyText}
      </span>
    </span>
  );
}
