import { IconCheck } from '@/components/ui/Icon';
import type { Order } from '@/types';

import { PASSOS } from './orderLabels';

export function Passos({ status }: { status: Order['status'] }) {
  const atual = PASSOS.findIndex(p => p.status === status);
  if (atual < 0) return null;
  return (
    <ol aria-label="Andamento do pedido" className="flex items-start">
      {PASSOS.map((p, i) => {
        // Entregue é o fim: o último passo já aparece como feito.
        const fim = status === 'delivered';
        const feito = i < atual || (fim && i === atual),
          agora = i === atual;
        return (
          <li
            key={p.status}
            aria-current={agora ? 'step' : undefined}
            className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5"
          >
            {i > 0 && (
              <span
                aria-hidden="true"
                className={`absolute top-3.5 right-1/2 h-0.5 w-full ${i <= atual ? 'bg-clay' : 'bg-mist'}`}
              />
            )}
            <span
              className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-full text-[13px] font-bold sm:text-[12px] ${
                feito
                  ? 'bg-clay text-paper'
                  : agora
                    ? 'bg-clay text-paper ring-4 ring-clay/20'
                    : 'border border-mist bg-warm text-faint'
              }`}
            >
              {feito ? <IconCheck size={13} /> : i + 1}
            </span>
            <span
              className={`text-center text-[15px] leading-tight sm:text-[12px] ${agora ? 'font-bold text-ink' : feito ? 'font-medium text-mid' : 'text-faint'}`}
            >
              {p.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
