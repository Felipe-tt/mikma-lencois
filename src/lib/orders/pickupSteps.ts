import type { Order, OrderStatus } from '@/types';

interface Step {
  status: OrderStatus;
  label: string;
}

/** Retirada na loja (o pedido antigo guardava a entrega em selectedShipping). */
export function isPickup(order: Pick<Order, 'delivery'>): boolean {
  const old = (order as { selectedShipping?: { carrier?: string } }).selectedShipping;
  return (order.delivery?.carrier ?? old?.carrier) === 'pickup';
}

/** Nome da situação do pedido: quem buscou na loja vê "Retirado", não "Entregue". */
export function statusLabel(labels: Partial<Record<string, string>>, order: Pick<Order, 'delivery' | 'status'>) {
  return order.status === 'delivered' && isPickup(order) ? 'Retirado' : labels[order.status];
}

/**
 * Etapas do pedido para mostrar. Quem retira na loja não tem "A caminho":
 * a etapa ficava com o caminhão e nunca acendia, e o fim é "Retirado".
 */
export function stepsForOrder<T extends Step>(steps: T[], order: Pick<Order, 'delivery' | 'status'>): T[] {
  if (!isPickup(order) || order.status === 'shipped') return steps;
  return steps
    .filter(s => s.status !== 'shipped')
    .map(s => (s.status === 'delivered' ? { ...s, label: 'Retirado' } : s));
}
