import { formatCurrency, formatQuando as quando } from '@/lib/utils/format';

import { STATUS_LABELS, STATUS_BADGE, PASSOS } from './orderLabels';
import type { OrderPageModel } from './orderModel';
import { Passos } from './Passos';

// Cabeçalho: de quem é, quanto, como vai e em que passo está.
export function OrderHeader({ f }: { f: OrderPageModel }) {
  const { router, order, nomeCliente, pecas, envioCurto } = f;
  return (
    <>
      {/* Cabeçalho: de quem é, quanto, como vai e em que passo está. */}
      <div className="mb-5 flex items-start gap-2">
        {/* Aberto pelo aviso do celular (aba nova, sem histórico), voltar
            saía do painel: aí vai para a lista. */}
        <button
          onClick={() => {
            if (window.history.length > 1) router.back();
            else router.push('/painel/pedidos');
          }}
          aria-label="Voltar para os pedidos"
          className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-faint transition-[background-color,color,transform] duration-150 hover:bg-paper hover:text-ink active:scale-90"
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M19 12H5M12 5l-7 7 7 7" />
          </svg>
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-display text-[22px] leading-tight font-normal text-ink">
              {nomeCliente ? `Pedido de ${nomeCliente}` : `Pedido #${order.id.slice(-8).toUpperCase()}`}
            </h1>
            <span className={`${STATUS_BADGE[order.status] ?? 'badge'}`}>{STATUS_LABELS[order.status]}</span>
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
            <p className="text-[13px] text-faint sm:text-[12px]">Peças</p>
            <p className="tabular-nums text-[17px] font-semibold text-ink">{pecas}</p>
          </div>
          <div>
            <p className="text-[13px] text-faint sm:text-[12px]">{order.payment.paidAt ? 'Pago' : 'Total'}</p>
            <p className="tabular-nums text-[17px] font-semibold text-ink">{formatCurrency(order.totalCents)}</p>
          </div>
          <div className="min-w-0">
            <p className="text-[13px] text-faint sm:text-[12px]">Envio</p>
            <p className="truncate text-[15px] font-semibold text-ink">{envioCurto}</p>
          </div>
        </div>
        {PASSOS.some(p => p.status === order.status) && (
          <div className="border-mist mt-4 border-t pt-4">
            <Passos status={order.status} />
          </div>
        )}
      </div>
    </>
  );
}
