import { IconCheck } from '@/components/ui/Icon';

// ── Accordion section ─────────────────────────────────────────────────────────
export function Section({
  num,
  label,
  done,
  open,
  onEdit,
  summary,
  children,
}: {
  num: number;
  label: string;
  done?: boolean;
  open: boolean;
  onEdit?: () => void;
  summary?: string;
  children: React.ReactNode;
}) {
  // Seção concluída e fechada: o cabeçalho inteiro vira o botão "Editar".
  const editable = !!done && !open && !!onEdit;
  const HeaderTag = editable ? 'button' : 'div';
  return (
    <div
      className={`border scroll-mt-36 overflow-hidden rounded-2xl transition-colors ${open ? 'border-ink/20' : 'border-mist'}`}
    >
      <HeaderTag
        {...(editable ? { type: 'button' as const, onClick: onEdit } : {})}
        className={`flex w-full items-center gap-3 px-5 py-4 text-left ${editable ? 'cursor-pointer transition-colors hover:bg-paper/60' : ''}`}
      >
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
            done && !open ? 'bg-clay text-paper' : open ? 'bg-ink text-paper' : 'border-mist border-2 text-faint'
          }`}
        >
          {done && !open ? <IconCheck size={11} strokeWidth={3} strokeLinejoin="miter" /> : num}
        </span>
        <div className="min-w-0 flex-1">
          <h2
            id={`co-step-${num}`}
            tabIndex={-1}
            className={`font-display text-[1.15rem] leading-none font-normal transition-colors focus:outline-none ${open ? 'text-ink' : done ? 'text-mid' : 'text-faint'}`}
          >
            {label}
          </h2>
          {/* Etapa concluída e fechada: mostra o que foi preenchido, pra
              conferir sem abrir (principalmente quando veio do perfil). */}
          {editable && summary && <p className="mt-1.5 truncate text-[12.5px] text-faint">{summary}</p>}
        </div>
        {editable && (
          // Sem aria-label no botão: o nome dele é o título + o resumo + "Editar".
          <span className="shrink-0 text-xs font-semibold text-clay transition-colors hover:text-clay-d">Editar</span>
        )}
      </HeaderTag>
      {open && (
        <div data-step-body className="animate-fade-in px-5 pb-5">
          {children}
        </div>
      )}
    </div>
  );
}
