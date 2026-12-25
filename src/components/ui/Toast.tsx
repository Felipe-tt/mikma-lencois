'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';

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
 *
 * `duration` + `onTimeout` fecham o aviso sozinho. O tempo para enquanto o
 * mouse ou o foco estão dentro dele (quem vai clicar em "Desfazer" não perde
 * o botão no meio do caminho) e continua de onde parou ao sair. `resetKey`
 * recomeça a contagem quando chega um aviso novo com o toast já aberto.
 */
const OFFSET = {
  below: { hidden: 'translate-y-2', start: 'starting:translate-y-2' },
  above: { hidden: '-translate-y-2', start: 'starting:-translate-y-2' },
  'above-mobile': {
    hidden: '-translate-y-2 sm:translate-y-2',
    start: 'starting:-translate-y-2 sm:starting:translate-y-2',
  },
} as const;

export function Toast({
  open,
  children,
  className,
  role = 'status',
  from = 'below',
  duration,
  onTimeout,
  resetKey,
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
  role?: 'status' | 'alert';
  from?: keyof typeof OFFSET;
  duration?: number;
  onTimeout?: () => void;
  resetKey?: unknown;
}) {
  // Guarda o último conteúdo para ele continuar visível durante a saída.
  const [shown, setShown] = useState<ReactNode>(open ? children : null);
  if (open && children !== shown) setShown(children);

  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const left = useRef(0);
  const since = useRef(0);
  const hover = useRef(false);
  const timeoutRef = useRef(onTimeout);
  useEffect(() => {
    timeoutRef.current = onTimeout;
  });

  function pause() {
    if (timer.current === undefined) return;
    clearTimeout(timer.current);
    timer.current = undefined;
    left.current -= Date.now() - since.current;
  }
  function resume() {
    if (!open || !duration || timer.current !== undefined) return;
    if (hover.current || box.current?.contains(document.activeElement)) return;
    since.current = Date.now();
    timer.current = setTimeout(
      () => {
        timer.current = undefined;
        timeoutRef.current?.();
      },
      Math.max(0, left.current),
    );
  }

  useEffect(() => {
    if (!open || !duration) return;
    left.current = duration;
    // Mouse parado em cima quando o aviso (re)abre também segura o tempo.
    hover.current = !!box.current?.matches(':hover') && matchMedia('(hover: hover)').matches;
    resume();
    return () => {
      clearTimeout(timer.current);
      timer.current = undefined;
    };
    // resume lê as props desta renderização; reinicia só quando abre ou muda o aviso.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, duration, resetKey]);

  return (
    <div
      ref={box}
      role={role}
      onPointerEnter={e => {
        if (e.pointerType === 'mouse') {
          hover.current = true;
          pause();
        }
      }}
      onPointerLeave={e => {
        if (e.pointerType === 'mouse') {
          hover.current = false;
          resume();
        }
      }}
      onFocus={pause}
      onBlur={e => {
        if (!box.current?.contains(e.relatedTarget as Node | null)) resume();
      }}
      onTransitionEnd={e => {
        if (!open && e.target === e.currentTarget && e.propertyName === 'opacity') setShown(null);
      }}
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
