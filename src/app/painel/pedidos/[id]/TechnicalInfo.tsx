import { IconMaintenance, IconChevronDown } from '@/components/ui/Icon';
import { InfoRow } from '@/components/ui/InfoRow';

import { formatDateTime, ARROW } from './orderLabels';
import type { OrderPageModel } from './orderModel';

// Informações técnicas do pedido.
export function TechnicalInfo({ f }: { f: OrderPageModel }) {
  const { order } = f;
  return (
    <details className="bg-paper border border-mist group overflow-hidden rounded-2xl">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2.5 px-5 py-3 select-none">
        <IconMaintenance size={15} className="shrink-0 text-faint" />
        <span className="text-[15px] font-medium text-mid sm:text-[13px]">Informações técnicas</span>
        <IconChevronDown size={14} strokeWidth={2} className={`${ARROW} ml-auto`} />
      </summary>
      <div className="px-5 py-1">
        <InfoRow label="ID do pedido" value={order.id} mono />
        <InfoRow label="ID do cliente" value={order.userId} mono />
        {order.payment.method === 'pix' && <InfoRow label="ID da transação" value={order.payment.txId} mono />}
        <InfoRow label="Criado em" value={formatDateTime(order.createdAt)} />
        <InfoRow label="Última atualização" value={order.updatedAt ? formatDateTime(order.updatedAt) : null} />
      </div>
    </details>
  );
}
