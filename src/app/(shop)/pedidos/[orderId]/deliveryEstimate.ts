import { addBusinessDays } from '@/lib/shipping/deliveryDate';
import { dayBr, TIME_ZONE, tsToDate } from '@/lib/utils/format';
import type { Order } from '@/types';

export interface DeliveryEstimate {
  /** "quinta, 08/01" */
  label: string;
  /** Hoje já passou do dia previsto (calendário de Brasília). */
  late: boolean;
}

/**
 * Até quando o pedido chega, com a mesma conta dos e-mails: pago e ainda na
 * loja, o prazo cheio desde o pagamento (já conta os dias para postar);
 * despachado, só o transporte, desde o despacho. Retirada e entrega no mesmo
 * dia (Uber) não têm previsão em dias.
 */
export function deliveryEstimate(
  order: Pick<Order, 'status' | 'delivery' | 'payment' | 'createdAt'>,
  now: number,
): DeliveryEstimate | null {
  const d = order.delivery;
  if (!d || !d.carrier || d.carrier === 'pickup' || d.carrier === 'uber_direct') return null;
  const shipped = order.status === 'shipped';
  if (!shipped && order.status !== 'paid' && order.status !== 'preparing') return null;
  const days = shipped ? (d.transitDays ?? d.estimatedDays) : d.estimatedDays;
  const fromIso = shipped ? d.dispatchedAt : (order.payment.paidAt ?? order.createdAt);
  if (typeof days !== 'number' || days <= 0 || !fromIso) return null;
  // Na tela do pedido as datas chegam como Timestamp do Firestore, não texto:
  // `new Date` dava data inválida e a previsão nunca aparecia.
  const from = tsToDate(fromIso);
  if (Number.isNaN(from.getTime())) return null;
  const eta = addBusinessDays(from, days);
  return {
    label: eta.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', timeZone: TIME_ZONE }),
    late: dayBr(new Date(now)) > eta.toISOString().slice(0, 10),
  };
}
