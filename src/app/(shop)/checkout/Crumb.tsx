import { IconCheck } from '@/components/ui/Icon';

export function Crumb({ state, label }: { state: 'done' | 'active' | 'pending'; label: string }) {
  return (
    <span
      aria-current={state === 'active' ? 'step' : undefined}
      className={`flex shrink-0 items-center gap-1.5 transition-opacity duration-200 ${state === 'pending' ? 'opacity-40' : ''}`}
    >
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
