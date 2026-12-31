import { IconCheck } from '@/components/ui/Icon';
import { stepsForOrder } from '@/lib/orders/pickupSteps';
import type { Order } from '@/types';

import { STEPS } from './orderLabels';

export function Steps({ order }: { order: Order }) {
  const { status } = order;
  const steps = stepsForOrder(STEPS, order);
  const current = steps.findIndex(p => p.status === status);
  if (current < 0) return null;
  // -mx-3 no celular: usa a margem do cartão para os rótulos "Separando"
  // e "A caminho" não ficarem colados um no outro.
  return (
    <ol aria-label="Andamento do pedido" className="-mx-3 flex items-start sm:mx-0">
      {steps.map((p, i) => {
        // Entregue é o fim: o último passo já aparece como feito.
        const finished = status === 'delivered';
        const done = i < current || (finished && i === current),
          isNow = i === current;
        return (
          <li
            key={p.status}
            aria-current={isNow ? 'step' : undefined}
            className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5"
          >
            {i > 0 && (
              <span
                aria-hidden="true"
                className={`absolute top-3.5 right-1/2 h-0.5 w-full ${i <= current ? 'bg-clay' : 'bg-mist'}`}
              />
            )}
            <span
              className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold sm:text-[12px] ${
                done
                  ? 'bg-clay text-paper'
                  : isNow
                    ? 'bg-clay text-paper ring-4 ring-clay/20'
                    : 'border border-mist bg-warm text-faint'
              }`}
            >
              {done ? <IconCheck size={13} /> : i + 1}
            </span>
            {/* 14px no celular: com 15px, "Separando" e "A caminho" em negrito
                não cabiam em 1/4 da tela e encostavam um no outro. */}
            <span
              className={`px-0.5 text-center text-[14px] leading-tight sm:text-[12px] ${isNow ? 'font-bold text-ink' : done ? 'font-medium text-mid' : 'text-faint'}`}
            >
              {p.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
