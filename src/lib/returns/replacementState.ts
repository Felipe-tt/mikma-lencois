import { paymentWindowMs } from '@/lib/orders/paymentWindow';

/**
 * Situação do pedido da peça nova de uma troca:
 * - aguardando: falta o cliente pagar a diferença;
 * - venceu: não pagou no prazo e o pedido foi cancelado (dá para criar outro);
 * - pago: pronto para enviar assim que as peças antigas forem conferidas;
 * - outro: já enviado, entregue ou cancelado depois de pago.
 */
export type ReplacementState = 'aguardando' | 'venceu' | 'pago' | 'outro';

interface ReplacementOrder {
  status?: string;
  createdAt?: unknown;
  payment?: { paidAt?: unknown } | null;
}

export function replacementState(order: ReplacementOrder): ReplacementState {
  if (order.status === 'pending_payment' || order.status === 'payment_expired') return 'aguardando';
  if (order.status === 'cancelled' && !order.payment?.paidAt) return 'venceu';
  return order.status === 'paid' ? 'pago' : 'outro';
}

/** Último momento para pagar a peça nova (ISO). */
export function replacementPayBy(order: ReplacementOrder): string | undefined {
  const createdMs = new Date(order.createdAt as string).getTime();
  return Number.isFinite(createdMs) ? new Date(createdMs + paymentWindowMs({ troca: true })).toISOString() : undefined;
}
