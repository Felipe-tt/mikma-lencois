import { BackLink } from '@/components/ui/BackLink';
import { formatCurrency, formatTsDateTime } from '@/lib/utils/format';

import type { CustomerOrderModel } from './orderModel';

// Cabeçalho: número, data e situação do pedido.
export function OrderHeader({ f }: { f: CustomerOrderModel }) {
  const { order, isCancelled } = f;
  return (
    <div className="border-mist border-b bg-warm/60">
      <div className="container-shop py-6 sm:py-8">
        <BackLink href="/conta/pedidos">Meus pedidos</BackLink>
        <div className="flex flex-wrap items-center gap-3 pb-1">
          <h1 className="font-display tabular-nums text-[1.9rem] leading-[1.05] font-normal tracking-[-0.015em] text-ink sm:text-4xl">
            Pedido #{order.id.slice(-8).toUpperCase()}
          </h1>
          {isCancelled && (
            <span className="border rounded-full border-red-200 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-600">
              Cancelado
            </span>
          )}
        </div>
        <p className="mt-2 flex flex-wrap gap-x-2 gap-y-1 text-[13px] text-mid">
          {order.createdAt && <span>Feito em {formatTsDateTime(order.createdAt)}</span>}
          <span className="text-mist-d" aria-hidden="true">
            ·
          </span>
          <span>
            {order.items.reduce((n, it) => n + it.quantity, 0)}{' '}
            {order.items.reduce((n, it) => n + it.quantity, 0) === 1 ? 'item' : 'itens'}
          </span>
          <span className="text-mist-d" aria-hidden="true">
            ·
          </span>
          <span className="tabular-nums font-medium text-ink">{formatCurrency(order.totalCents)}</span>
        </p>
      </div>
    </div>
  );
}
