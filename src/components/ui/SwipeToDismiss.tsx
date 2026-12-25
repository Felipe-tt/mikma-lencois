'use client';

import { useRef, useState } from 'react';

/** Igual a --motion-exit (globals.css). */
const EXIT_MS = 180;

function reduced() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Aviso que sai arrastando para a esquerda ou para a direita, como as
 * notificações do celular. Toque curto continua chegando nos botões.
 */
export function SwipeToDismiss({
  onDismiss,
  className = '',
  children,
}: {
  onDismiss: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  const start = useRef<{ x: number; id: number } | null>(null);
  const [dx, setDx] = useState(0);
  const [leaving, setLeaving] = useState<0 | 1 | -1>(0);
  const [dragging, setDragging] = useState(false);

  function end() {
    if (!start.current) return;
    start.current = null;
    setDragging(false);
    if (Math.abs(dx) > 70) {
      setLeaving(dx > 0 ? 1 : -1);
      setTimeout(onDismiss, EXIT_MS);
    } else {
      setDx(0);
    }
  }

  // Saindo: continua na direção do dedo, acelerando (ease-exit) e mais
  // curto; voltando ao lugar: desacelera (ease-enter). Antes as duas
  // usavam ease-out, e o aviso "freava" justo quando estava indo embora.
  // Com movimento reduzido, solto ele só some, sem atravessar a tela.
  const offset = leaving ? (reduced() ? dx : leaving * 480) : dx;
  return (
    <div
      className={`touch-pan-y select-none ${className}`}
      style={{
        transform: `translateX(${offset}px)`,
        opacity: leaving ? 0 : 1 - Math.min(Math.abs(dx) / 260, 0.6),
        transition: dragging
          ? 'none'
          : leaving
            ? `transform ${EXIT_MS}ms var(--ease-exit), opacity ${EXIT_MS}ms var(--ease-exit)`
            : 'transform 220ms var(--ease-enter), opacity 220ms var(--ease-enter)',
      }}
      onPointerDown={e => {
        // Só o gesto em cima do aviso; o botão "Desfazer" continua clicável.
        start.current = { x: e.clientX, id: e.pointerId };
        setDragging(true);
      }}
      onPointerMove={e => {
        if (!start.current || start.current.id !== e.pointerId) return;
        const d = e.clientX - start.current.x;
        if (Math.abs(d) > 6 && !(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }
        setDx(d);
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {children}
    </div>
  );
}
