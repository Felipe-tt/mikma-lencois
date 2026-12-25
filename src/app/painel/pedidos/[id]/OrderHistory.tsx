import { IconClock, IconChevronDown } from '@/components/ui/Icon';
import { formatQuando as quando } from '@/lib/utils/format';

import { TIMELINE_ICON_COMP, TIMELINE_TONE, TIMELINE_TONE_MUTED, timelineLabel, ARROW } from './orderLabels';
import type { OrderPageModel } from './orderModel';

// Histórico do pedido.
export function OrderHistory({ f }: { f: OrderPageModel }) {
  const { order, timeline } = f;
  return (
    <details className="bg-paper border border-mist group overflow-hidden rounded-2xl">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2.5 px-5 py-3 select-none">
        <IconClock size={16} className="shrink-0 text-clay" />
        <span className="shrink-0 text-[15px] font-semibold text-ink">Histórico</span>
        {timeline[0] && (
          <span className="ml-auto truncate pl-2 text-[13px] text-faint sm:text-[12px]">
            {timelineLabel(timeline[0].status, order)}, {quando(timeline[0].at)}
          </span>
        )}
        <IconChevronDown size={14} strokeWidth={2} className={`${ARROW} shrink-0`} />
      </summary>
      <div className="px-5 pt-1 pb-4">
        {timeline.length === 0 ? (
          <p className="py-3 text-center text-[13px] text-faint sm:text-[12px]">Sem histórico registrado.</p>
        ) : (
          <div className="relative">
            {timeline.length > 1 && <div className="absolute top-4 bottom-4 left-[15px] w-px bg-mist" />}
            <div className="flex flex-col gap-4">
              {timeline.map((ev, i) => {
                const TLIcon = TIMELINE_ICON_COMP[ev.status] ?? IconClock;
                const isLatest = i === 0;
                const tone = isLatest ? (TIMELINE_TONE[ev.status] ?? TIMELINE_TONE_MUTED) : TIMELINE_TONE_MUTED;
                return (
                  <div key={i} className="flex items-start gap-3.5">
                    {/* Caixa fixa: ícones de tamanhos diferentes ficam centrados na linha */}
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center">
                      <div
                        className={`border relative z-10 flex shrink-0 items-center justify-center rounded-full transition-colors ${tone} ${isLatest ? 'h-8 w-8' : 'h-7 w-7'}`}
                      >
                        <TLIcon size={isLatest ? 14 : 12} />
                      </div>
                    </div>
                    <div className="flex-1 pt-1">
                      <p
                        className={`leading-snug ${isLatest ? 'text-[15px] font-semibold text-ink sm:text-[13.5px]' : 'text-[15px] font-medium text-mid sm:text-[13px]'}`}
                      >
                        {timelineLabel(ev.status, order)}
                      </p>
                      {ev.note && (
                        <p className="mt-0.5 text-[13px] leading-relaxed text-faint italic sm:text-[12px]">{ev.note}</p>
                      )}
                      <p className="tabular-nums mt-1 text-[13px] text-faint sm:text-[12px]">{quando(ev.at)}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </details>
  );
}
