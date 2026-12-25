'use client';

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { useOverlay } from '@/lib/hooks/useOverlay';

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  /** URL/rota real que esse preview representa, ex: "/" ou "/sobre", mostrado na barra do "navegador" */
  routeLabel: string;
  children: React.ReactNode;
}

type Viewport = 'desktop' | 'mobile';

const VIEWPORTS: Array<{ id: Viewport; label: string; icon: React.ReactNode }> = [
  {
    id: 'desktop',
    label: 'Desktop',
    icon: (
      <svg
        aria-hidden="true"
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <rect x="2" y="4" width="20" height="13" rx="1.5" />
        <path d="M8 21h8M12 17v4" />
      </svg>
    ),
  },
  {
    id: 'mobile',
    label: 'Mobile',
    icon: (
      <svg
        aria-hidden="true"
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <rect x="6" y="2" width="12" height="20" rx="2" />
        <path d="M11 18h2" />
      </svg>
    ),
  },
];

export function PreviewModal({ open, onClose, title, routeLabel, children }: Props) {
  const [viewport, setViewport] = useState<Viewport>('desktop');
  const panelRef = useRef<HTMLDivElement>(null);
  const { mounted, state } = useOverlay({ open, onClose, panelRef });

  if (!mounted) return null;

  return createPortal(
    <div
      className="overlay-backdrop fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-8"
      data-state={state}
      onClick={onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={`Pré-visualização: ${title}`}
        data-variant="dialog"
        className={`bg-paper overlay-panel flex max-h-full w-full flex-col overflow-hidden rounded-2xl shadow-2xl ${viewport === 'mobile' ? 'max-w-[480px]' : 'max-w-[1180px]'}`}
        onClick={e => e.stopPropagation()}
      >
        {/* ── Toolbar ── */}
        <div className="flex shrink-0 items-center justify-between gap-3 bg-ink px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex shrink-0 items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#E6553C]/70" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#E8B339]/70" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#4FAE6E]/70" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-paper sm:text-[12px]">{title}</p>
              <p className="truncate font-mono text-[13px] text-paper/40 sm:text-[12px]">mikma.com.br{routeLabel}</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Viewport toggle */}
            <div className="flex items-center rounded-lg bg-paper/10 p-0.5">
              {VIEWPORTS.map(({ id, label, icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={viewport === id}
                  onClick={() => setViewport(id)}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-[background-color,color] duration-150 sm:text-[12px] ${
                    viewport === id ? 'bg-paper text-ink' : 'text-paper/60 hover:text-paper'
                  }`}
                >
                  {icon}
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>

            <button
              onClick={onClose}
              type="button"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-paper/60 transition-[color,background-color,transform] duration-150 hover:bg-paper/10 hover:text-paper active:scale-90"
              aria-label="Fechar pré-visualização"
            >
              <svg
                aria-hidden="true"
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* ── Frame ── */}
        <div className="max-h-[78vh] flex-1 overflow-auto bg-mist">
          <div
            className={`bg-white mx-auto transition-[max-width] duration-200 dark:bg-warm ${viewport === 'mobile' ? 'max-w-[420px]' : 'max-w-full'}`}
          >
            {children}
          </div>
        </div>

        {/* ── Footer hint ── */}
        <div className="bg-paper border-mist flex shrink-0 items-center justify-between border-t px-4 py-2.5">
          <p className="text-[13px] text-faint sm:text-[12px]">
            Pré-visualização ao vivo, reflete o que você digitou, ainda não salvo
          </p>
          <button
            type="button"
            onClick={onClose}
            className="text-[15px] font-semibold text-mid transition-colors hover:text-ink sm:text-[12px]"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Botão padrão "Visualizar" usado dentro de cada Section do painel */
export function PreviewButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex shrink-0 items-center gap-1.5 text-[15px] font-semibold text-clay transition-colors hover:text-ink sm:text-[12px]"
    >
      <svg
        aria-hidden="true"
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
      Visualizar
    </button>
  );
}
