import { stepsForOrder } from '@/lib/orders/pickupSteps';
import type { Order, OrderStatus } from '@/types';

// anteriores ficam neutros, evita efeito confete numa lista longa.
export const TIMELINE_TONE: Record<string, string> = {
  created: 'bg-stone-100 text-stone-500',
  payment_initiated: 'bg-warm text-mid',
  payment_confirmed: 'bg-emerald-50 text-emerald-700',
  payment_expired: 'bg-amber-50 text-amber-700',
  payment_failed: 'bg-red-50 text-red-700',
  pending_payment: 'bg-amber-50 text-amber-700',
  paid: 'bg-emerald-50 text-emerald-700',
  preparing: 'bg-clay/10 text-clay',
  ready_for_pickup: 'bg-emerald-50 text-emerald-700',
  shipped: 'bg-clay/10 text-clay',
  delivery_cancelled: 'bg-amber-50 text-amber-700',
  delivered: 'bg-emerald-50 text-emerald-700',
  cancelled: 'bg-red-50 text-red-700',
};
export const TIMELINE_TONE_MUTED = 'bg-warm text-faint ring-1 ring-inset ring-mist';

const STATUS_STEPS: Array<{ status: OrderStatus; label: string }> = [
  { status: 'pending_payment', label: 'Aguardando pagamento' },
  { status: 'paid', label: 'Pagamento confirmado' },
  { status: 'preparing', label: 'Em preparo' },
  { status: 'shipped', label: 'A caminho' },
  { status: 'delivered', label: 'Entregue' },
];

/** Etapas deste pedido e em qual ele está. */
export function orderSteps(order: Pick<Order, 'delivery' | 'status'>) {
  const steps = stepsForOrder(STATUS_STEPS, order);
  const current = Math.max(
    0,
    steps.findIndex(s => s.status === order.status),
  );
  // Já pago: "Aguardando pagamento" com o visto do lado dizia as duas coisas.
  return { steps: current > 0 ? [{ ...steps[0], label: 'Pedido feito' }, ...steps.slice(1)] : steps, current };
}
