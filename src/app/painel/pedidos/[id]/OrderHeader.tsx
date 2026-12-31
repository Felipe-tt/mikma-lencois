import { PanelBackLink } from '@/components/panel/PanelBackLink';
import { statusLabel } from '@/lib/orders/pickupSteps';
import { formatCurrency, formatWhen as quando } from '@/lib/utils/format';

import { STATUS_LABELS, STATUS_BADGE, STEPS } from './orderLabels';
import type { OrderPageModel } from './orderModel';
import { Steps } from './Steps';

// Cabeçalho: de quem é, quanto, como vai e em que passo está.
export function OrderHeader({ f }: { f: OrderPageModel }) {
  const { router, order, nomeCliente, pecas, envioCurto } = f;
  return (
    <>
      {/* Cabeçalho: de quem é, quanto, como vai e em que passo está. */}
      <div className="mb-5">
        {/* Aberto pelo aviso do celular (aba nova, sem histórico), voltar
            saía do painel: aí o link leva para a lista. */}
        <PanelBackLink
          href="/painel/pedidos"
          onClick={e => {
            if (window.history.length > 1) {
              e.preventDefault();
              router.back();
            }
          }}
        >
          Voltar aos pedidos
        </PanelBackLink>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-display text-[22px] leading-tight font-normal text-ink">
              {nomeCliente ? `Pedido de ${nomeCliente}` : `Pedido #${order.id.slice(-8).toUpperCase()}`}
            </h1>
            <span className={`${STATUS_BADGE[order.status] ?? 'badge'}`}>{statusLabel(STATUS_LABELS, order)}</span>
          </div>
          <p className="mt-1 text-[15px] text-faint sm:text-[13px]">
            {nomeCliente && <span className="font-mono">#{order.id.slice(-8).toUpperCase()} · </span>}
            Feito {quando(order.createdAt)}
          </p>
        </div>
      </div>

      <div className="bg-paper border border-mist mb-4 rounded-2xl px-5 py-4">
        <div className="grid grid-cols-3 gap-3 text-center">
          <div>
            <p className="text-[14px] text-faint sm:text-[12px]">Peças</p>
            <p className="tabular-nums text-[17px] font-semibold text-ink">{pecas}</p>
          </div>
          <div>
            <p className="text-[14px] text-faint sm:text-[12px]">{order.payment.paidAt ? 'Pago' : 'Total'}</p>
            <p className="tabular-nums text-[17px] font-semibold text-ink">{formatCurrency(order.totalCents)}</p>
          </div>
          <div className="min-w-0">
            <p className="text-[14px] text-faint sm:text-[12px]">Envio</p>
            <p className="truncate text-[15px] font-semibold text-ink">{envioCurto}</p>
          </div>
        </div>
        {STEPS.some(p => p.status === order.status) && (
          <div className="border-mist mt-4 border-t pt-4">
            <Steps order={order} />
          </div>
        )}
      </div>
    </>
  );
}
