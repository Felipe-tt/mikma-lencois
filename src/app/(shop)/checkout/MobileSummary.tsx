import { IconChevronDown } from '@/components/ui/Icon';
import { Rolling } from '@/components/ui/Rolling';
import { formatCurrency } from '@/lib/utils/format';

import type { CheckoutModel } from './checkoutModel';
import { ItemRows } from './ItemRows';
import { TotalRows } from './TotalRows';

// Abaixo de lg o resumo lateral some: esta barra mostra o que está sendo comprado.
export function MobileSummary({ f }: { f: CheckoutModel }) {
  const { summaryOpen, setSummaryOpen, total, totalItems } = f;
  return (
    <div className="border border-mist bg-white w-full overflow-hidden rounded-2xl lg:hidden dark:bg-warm">
      <button
        type="button"
        onClick={() => setSummaryOpen(o => !o)}
        aria-expanded={summaryOpen}
        aria-controls="co-mobile-summary"
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-paper/60"
      >
        <span className="flex items-center gap-2 text-[13px] font-semibold text-ink">
          {summaryOpen ? 'Ocultar resumo' : 'Ver resumo'}
          <IconChevronDown
            size={12}
            strokeWidth={2.5}
            strokeLinejoin="miter"
            className={`text-faint transition-transform duration-300 motion-reduce:transition-none ${summaryOpen ? 'rotate-180' : ''}`}
          />
        </span>
        <span className="tabular-nums text-[13px] text-mid">
          {totalItems} {totalItems === 1 ? 'item' : 'itens'} ·{' '}
          <span className="font-semibold text-ink">
            <Rolling value={total}>{formatCurrency(total)}</Rolling>
          </span>
        </span>
      </button>
      <div
        id="co-mobile-summary"
        inert={!summaryOpen}
        className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${summaryOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
      >
        <div className="overflow-hidden">
          <div className="border-mist flex flex-col gap-4 border-t px-5 pt-1 pb-4">
            <div className="flex flex-col gap-4 pt-4">
              <ItemRows f={f} />
            </div>
            <div className="border-mist tabular-nums flex flex-col gap-2.5 border-t pt-4">
              <TotalRows f={f} />
              <div className="border-mist flex items-baseline justify-between border-t pt-2.5">
                <span className="text-sm font-bold text-ink">Total</span>
                <span className="font-display tabular-nums text-xl text-ink">
                  <Rolling value={total}>{formatCurrency(total)}</Rolling>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
