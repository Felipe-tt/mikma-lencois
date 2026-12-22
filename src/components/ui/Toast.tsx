'use client';
import { useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';

/**
 * Aviso flutuante (toast) com entrada e saída. Antes cada tela montava o
 * seu: entrava com fade e sumia de uma vez quando o estado zerava. Aqui a
 * região viva fica sempre na página (o leitor de tela lê cada aviso novo),
 * o último conteúdo continua visível durante a saída e só é limpo quando
 * ela acaba. Entrada curta desacelerando, saída mais rápida acelerando;
 * com "menos movimento" ligado, só o fade.
 *
 * `className` posiciona (fixed, top/bottom, largura); o visual do aviso
 * vem nos `children`, que podem ser `null` quando `open` é falso. `from`
 * diz de onde ele chega: de baixo (rodapé), de cima (preso ao topo) ou de
 * cima no celular e de baixo a partir do sm (aviso que troca de lugar).
 */
const OFFSET = {
  below: { hidden: 'translate-y-2', start: 'starting:translate-y-2' },
  above: { hidden: '-translate-y-2', start: 'starting:-translate-y-2' },
  'above-mobile': { hidden: '-translate-y-2 sm:translate-y-2', start: 'starting:-translate-y-2 sm:starting:translate-y-2' },
} as const;

export function Toast({ open, children, className, role = 'status', from = 'below' }: {
  open: boolean;
  children: ReactNode;
  className?: string;
  role?: 'status' | 'alert';
  from?: keyof typeof OFFSET;
}) {
  // Guarda o último conteúdo para ele continuar visível durante a saída.
  const [shown, setShown] = useState<ReactNode>(open ? children : null);
  if (open && children !== shown) setShown(children);

  return (
    <div
      role={role}
      onTransitionEnd={e => { if (!open && e.target === e.currentTarget && e.propertyName === 'opacity') setShown(null); }}
      className={cn(
        'transition-[opacity,translate]',
        open
          ? `translate-y-0 opacity-100 duration-toast ease-enter starting:opacity-0 ${OFFSET[from].start} motion-reduce:starting:translate-y-0`
          : `pointer-events-none opacity-0 duration-exit ease-exit ${OFFSET[from].hidden} motion-reduce:translate-y-0`,
        className,
      )}
    >
      {shown}
    </div>
  );
}
