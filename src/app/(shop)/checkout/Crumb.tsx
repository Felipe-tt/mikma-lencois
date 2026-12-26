import { IconCheck } from '@/components/ui/Icon';

// Etapa que falta sem opacidade: o cinza claro a 40% ficava com contraste
// 1,8:1 (ilegível). Fica no cinza do texto secundário; a feita tem o check
// e a atual fica escura.
export function Crumb({ state, label }: { state: 'done' | 'active' | 'pending'; label: string }) {
  return (
    <span aria-current={state === 'active' ? 'step' : undefined} className="flex shrink-0 items-center gap-1.5">
      {state === 'done' && <IconCheck size={12} strokeWidth={3} strokeLinejoin="miter" className="text-emerald-700" />}
      <span
        className={`text-xs font-semibold transition-colors duration-200 ${state === 'active' ? 'text-ink' : 'text-faint'}`}
      >
        {label}
      </span>
    </span>
  );
}
export function CrumbDivider() {
  return <span className="shrink-0 text-xs text-mist">/</span>;
}
