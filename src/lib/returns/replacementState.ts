import { paymentWindowMs } from '@/lib/orders/paymentWindow';

/**
 * Situação do pedido da peça nova de uma troca:
 * - aguardando: falta o cliente pagar a diferença;
 * - venceu: não pagou no prazo e o pedido foi cancelado (dá para criar outro);
 * - pago: pronto para enviar assim que as peças antigas forem conferidas;
 * - cancelado: cancelado depois de pago (a troca sem diferença já nasce paga);
 * - outro: já enviado ou entregue.
 */
export type ReplacementState = 'aguardando' | 'venceu' | 'pago' | 'cancelado' | 'outro';

interface ReplacementOrder {
  status?: string;
  createdAt?: unknown;
  payment?: { paidAt?: unknown } | null;
}

export function replacementState(order: ReplacementOrder): ReplacementState {
  if (order.status === 'pending_payment' || order.status === 'payment_expired') return 'aguardando';
  if (order.status === 'cancelled') return order.payment?.paidAt ? 'cancelado' : 'venceu';
  return order.status === 'paid' ? 'pago' : 'outro';
}

/** Último momento para pagar a peça nova (ISO). */
export function replacementPayBy(order: ReplacementOrder): string | undefined {
  const createdMs = new Date(order.createdAt as string).getTime();
  return Number.isFinite(createdMs) ? new Date(createdMs + paymentWindowMs({ troca: true })).toISOString() : undefined;
}
