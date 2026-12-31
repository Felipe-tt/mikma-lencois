/**
 * Pagamento que chegou com o PIX já vencido, esperando a loja decidir
 * (marcar como pago ou estornar). Até lá o pedido não aceita outro PIX: o
 * cliente via "expirou", pagava de novo, e o primeiro valor sumia dos
 * estornos pendentes.
 */
export function latePaymentWaiting(
  payment: { lateCaptureTxId?: string; paidAt?: unknown; refundStatus?: string } | null | undefined,
): boolean {
  return !!payment?.lateCaptureTxId && !payment.paidAt && payment.refundStatus !== 'done';
}

export const LATE_PAYMENT_TEXT =
  'Recebemos o seu pagamento depois do vencimento do PIX. A loja está conferindo e fala com você: não precisa pagar de novo.';
