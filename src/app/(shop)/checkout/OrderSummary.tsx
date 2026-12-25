import { IconCheck } from '@/components/ui/Icon';
import { Rolling } from '@/components/ui/Rolling';
import { formatCurrency } from '@/lib/utils/format';

import type { CheckoutModel } from './checkoutModel';
import { ItemRows } from './ItemRows';
import { TotalRows } from './TotalRows';

// Resumo do pedido fixo ao lado, no computador.
export function OrderSummary({ f }: { f: CheckoutModel }) {
  const { payMethod, installments, total, totalItems, installVal } = f;
  return (
    <div className="bg-white border border-mist overflow-hidden rounded-2xl dark:bg-warm">
      {/* Header */}
      <div className="border-mist flex items-center justify-between border-b px-5 py-4">
        <h2 className="font-sans text-[10px] font-bold tracking-[0.2em] text-faint uppercase">Seu pedido</h2>
        <span className="text-xs text-faint">
          {totalItems} {totalItems === 1 ? 'item' : 'itens'}
        </span>
      </div>

      {/* Items */}
      <div className="flex flex-col gap-4 px-5 py-4">
        <ItemRows f={f} />
      </div>

      {/* Totais */}
      <div className="border-mist tabular-nums flex flex-col gap-2.5 border-t px-5 py-4">
        <TotalRows f={f} />
      </div>

      {/* Total */}
      <div className="border-mist flex items-center justify-between border-t px-5 py-4">
        <span className="text-sm font-bold text-ink">Total</span>
        <div className="text-right">
          <span className="font-display text-2xl text-ink">
            <Rolling value={total}>{formatCurrency(total)}</Rolling>
          </span>
          <p className="text-[10px] text-faint">
            {payMethod === 'credit' && installments > 1
              ? `${installments}x de ${formatCurrency(installVal)}`
              : payMethod === 'pix'
                ? 'à vista no PIX'
                : 'em 1x no cartão'}
          </p>
        </div>
      </div>

      {/* Info objetiva, prazo e política */}
      <div className="border-mist flex flex-col gap-2 border-t px-5 pt-4 pb-5">
        <div className="flex items-center gap-2 text-[11px] text-faint">
          <IconCheck size={11} strokeWidth={2} strokeLinejoin="miter" className="shrink-0" />
          Troca e devolução em até 7 dias
        </div>
        <div className="flex items-center gap-2 text-[11px] text-faint">
          <IconCheck size={11} strokeWidth={2} strokeLinejoin="miter" className="shrink-0" />
          PIX confirmado em segundos
        </div>
      </div>
    </div>
  );
}
