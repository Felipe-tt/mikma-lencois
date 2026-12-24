import type { ReactNode } from 'react';

/**
 * Texto de botão que vira "Gerando…" sem o botão mudar de largura. Os dois
 * textos ficam na mesma célula e o botão fica com a largura do maior; só o
 * atual aparece. Antes "Já paguei" virava "Consultando…" e o botão crescia
 * debaixo do dedo, empurrando o que estava ao lado.
 *
 * `spinner`: "light" em botão escuro, "dark" em botão claro.
 */
export function BusyLabel({ busy, idle, busyText, spinner = 'light' }: {
  busy: boolean; idle: ReactNode; busyText: string; spinner?: 'light' | 'dark';
}) {
  return (
    <span className="inline-grid place-items-center">
      <span className={`col-start-1 row-start-1 ${busy ? 'invisible' : ''}`}>{idle}</span>
      <span aria-hidden={!busy || undefined} className={`col-start-1 row-start-1 inline-flex items-center gap-2 whitespace-nowrap ${busy ? '' : 'invisible'}`}>
        {/* Sem o giro escondido: o spinner só existe quando está ocupado
            (a regra de botão ocupado da loja procura por ele). */}
        <span aria-hidden="true" className={`${busy ? (spinner === 'dark' ? 'spinner-dark' : 'spinner') : 'inline-block'} h-3.5 w-3.5 shrink-0`} />
        {busyText}
      </span>
    </span>
  );
}
