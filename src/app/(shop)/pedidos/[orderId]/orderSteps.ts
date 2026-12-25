import type { OrderStatus } from '@/types';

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
  shipped: 'bg-clay/10 text-clay',
  delivery_cancelled: 'bg-amber-50 text-amber-700',
  delivered: 'bg-emerald-50 text-emerald-700',
  cancelled: 'bg-red-50 text-red-700',
};
export const TIMELINE_TONE_MUTED = 'bg-warm text-faint ring-1 ring-inset ring-mist';

export const STATUS_STEPS: Array<{ status: OrderStatus; label: string }> = [
  { status: 'pending_payment', label: 'Aguardando pagamento' },
  { status: 'paid', label: 'Pagamento confirmado' },
  { status: 'preparing', label: 'Em preparação' },
  { status: 'shipped', label: 'A caminho' },
  { status: 'delivered', label: 'Entregue' },
];

export function stepIndex(status: OrderStatus) {
  const idx = STATUS_STEPS.findIndex(s => s.status === status);
  return idx === -1 ? 0 : idx;
}
