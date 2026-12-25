import type React from 'react';

import { IconChevronDown } from '@/components/ui/Icon';

// O que se ajusta uma vez e quase nunca mais fica recolhido: a aba abre
// com o que o vendedor usa no dia a dia.
export function MoreOptions({ desc, children }: { desc: string; children: React.ReactNode }) {
  return (
    <details className="group">
      <summary className="border border-mist bg-white flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl px-5 py-3 transition-colors select-none hover:bg-warm dark:bg-warm [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold text-ink">Mais opções</span>
          <span className="mt-0.5 block text-[15px] leading-snug text-mid sm:text-[13px]">{desc}</span>
        </span>
        <IconChevronDown
          size={18}
          strokeWidth={2}
          className="shrink-0 text-mid transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="flex flex-col gap-5 pt-5">{children}</div>
    </details>
  );
}
