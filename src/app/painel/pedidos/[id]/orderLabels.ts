import {
  IconTruck,
  IconProducts,
  IconBox,
  IconClock,
  IconHourglass,
  IconCheck,
  IconMoney,
  IconTrophy,
  IconAlert,
  IconX,
} from '@/components/ui/Icon';
import { TIME_ZONE } from '@/lib/utils/format';
import type { Order } from '@/types';

export const STATUS_LABELS: Record<Order['status'], string> = {
  pending_payment: 'Esperando pagamento',
  payment_expired: 'PIX venceu sem pagar',
  // Igual à lista de pedidos: "Pago" sozinho não dizia que falta separar.
  paid: 'Pago, falta separar',
  preparing: 'Separando',
  shipped: 'A caminho',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
};
export const STATUS_BADGE: Record<Order['status'], string> = {
  pending_payment: 'badge-pending',
  payment_expired: 'badge-pending',
  paid: 'badge-paid',
  preparing: 'badge-preparing',
  shipped: 'badge-shipped',
  delivered: 'badge-delivered',
  cancelled: 'badge-cancelled bg-warm',
};
export const STATUS_NEXT: Partial<Record<Order['status'], Order['status']>> = {
  paid: 'preparing',
  preparing: 'shipped',
  shipped: 'delivered',
};
const TIMELINE_LABEL: Record<string, string> = {
  created: 'Pedido criado',
  payment_initiated: 'Pagamento iniciado',
  payment_confirmed: 'Pagamento confirmado',
  payment_expired: 'PIX expirou sem pagamento',
  payment_failed: 'Pagamento recusado',
  pending_payment: 'Aguardando pagamento',
  paid: 'Pagamento recebido',
  preparing: 'Começou a separar o pedido',
  ready_for_pickup: 'Pronto para o cliente buscar',
  shipped: 'Pedido despachado',
  delivery_cancelled: 'Entrega cancelada, remetente corrigiu',
  cancel_requested: 'Cliente pediu para desistir da compra',
  cancel_withdrawn: 'Cliente decidiu manter o pedido',
  delivered: 'Pedido entregue ao cliente',
  cancelled: 'Pedido cancelado',
};

export const TIMELINE_ICON_COMP: Record<string, React.FC<{ size?: number; className?: string }>> = {
  created: IconProducts,
  payment_initiated: IconHourglass,
  payment_confirmed: IconCheck,
  payment_expired: IconClock,
  payment_failed: IconX,
  pending_payment: IconHourglass,
  paid: IconMoney,
  preparing: IconBox,
  ready_for_pickup: IconCheck,
  shipped: IconTruck,
  delivery_cancelled: IconAlert,
  cancel_requested: IconAlert,
  cancel_withdrawn: IconCheck,
  delivered: IconTrophy,
  cancelled: IconX,
};

// Mesma paleta dos badges de status do pedido (.badge-paid, .badge-shipped
// etc. em globals.css) — fundo pastel + texto colorido, não círculo sólido
// com ícone branco. Mantém a timeline visualmente ligada ao resto da tela
// (o badge de status grande no topo usa exatamente essas mesmas cores),
// em vez de introduzir uma paleta nova que não existe em nenhum outro
// lugar do app.
export const TIMELINE_TONE: Record<string, string> = {
  created:
    'bg-stone-100 text-stone-500 border-stone-200/80 dark:bg-stone-500/10 dark:text-stone-400 dark:border-stone-500/30',
  payment_initiated:
    'bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/30',
  payment_confirmed:
    'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30',
  payment_expired:
    'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30',
  payment_failed:
    'bg-red-50 text-red-700 border-red-200/80 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30',
  pending_payment:
    'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30',
  paid: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30',
  preparing:
    'bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-500/10 dark:text-blue-300 dark:border-blue-500/30',
  ready_for_pickup:
    'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30',
  shipped:
    'bg-violet-50 text-violet-700 border-violet-200/80 dark:bg-violet-500/10 dark:text-violet-300 dark:border-violet-500/30',
  delivery_cancelled:
    'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30',
  cancel_requested:
    'bg-red-50 text-red-700 border-red-200/80 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30',
  cancel_withdrawn:
    'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30',
  delivered:
    'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30',
  cancelled: 'bg-red-50 text-red-700 border-red-200/80 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30',
};
export const TIMELINE_TONE_MUTED = 'bg-warm text-faint border-mist';

export function timelineLabel(status: string, order: Order): string {
  if (status === 'payment_initiated') {
    return order.payment.method === 'card' ? 'Checkout de cartão iniciado' : 'PIX gerado, cliente viu o QR code';
  }
  return TIMELINE_LABEL[status] ?? status;
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (typeof value === 'object' && value !== null && 'seconds' in value) {
    return new Date((value as { seconds: number }).seconds * 1000);
  }
  if (value instanceof Date) return value;
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function formatDateTime(value: unknown): string {
  const d = toDate(value);
  if (!d) return '-';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: TIME_ZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return String(value);
  }
}

/** Seta dos blocos que abrem e fecham. O "⌄" de texto ficava alto, fora do
 *  centro da linha, e cada fonte desenhava de um jeito. */
export const ARROW =
  'text-faint transition-transform duration-200 ease-out group-open:rotate-180 motion-reduce:transition-none';

// Caminho normal de um pedido, do pagamento à entrega.
export const STEPS: Array<{ status: Order['status']; label: string }> = [
  { status: 'paid', label: 'Pago' },
  { status: 'preparing', label: 'Separando' },
  { status: 'shipped', label: 'A caminho' },
  { status: 'delivered', label: 'Entregue' },
];

// que caiu depois do cancelamento) não pode ser apagado.
// Aviso lido pelo leitor de tela depois de cada botão Copiar.
export const COPY_MSG: Record<string, string> = {
  pix: 'Código PIX copiado',
  tracking: 'Código de rastreio copiado',
  address: 'Endereço copiado',
};

export function hasMoneyHistory(order: Order): boolean {
  return !!order.payment?.paidAt || !!order.payment?.lateCaptureTxId;
}
