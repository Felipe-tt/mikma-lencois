'use client';
import { useState, type ReactNode } from 'react';

/**
 * Número que troca rolando: o valor novo entra deslizando poucos pixels
 * do lado para onde o número foi (subiu, vem de baixo; desceu, vem de
 * cima) com um fade, em 180 ms. Antes o dígito só trocava de um quadro
 * para o outro. Ninguém aponta isso como animação; o +/− e o total só
 * parecem mais firmes. Com "menos movimento", troca direto.
 *
 * `value` decide o sentido; `children` é o texto já formatado.
 */
export function Rolling({ value, children, className }: { value: number; children?: ReactNode; className?: string }) {
  const [state, setState] = useState({ value, dir: 0 });
  if (state.value !== value) setState({ value, dir: value > state.value ? 1 : -1 });
  return (
    <span className={`inline-flex overflow-hidden align-bottom ${className ?? ''}`}>
      <span key={value} className={state.dir > 0 ? 'roll-up' : state.dir < 0 ? 'roll-down' : undefined}>
        {children ?? value}
      </span>
    </span>
  );
}
