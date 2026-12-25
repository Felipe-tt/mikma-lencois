/**
 * A cobrança do evento é uma cobrança extra do pedido (paga em dobro), e não
 * a que pagou o pedido? Estornar ou perder a contestação dela não devolve o
 * pedido: o cliente continua tendo pago uma vez.
 */
export function isExtraCharge(payment: unknown, chargeId: string): boolean {
  const p = (payment ?? {}) as {
    txId?: string;
    checkoutId?: string;
    lateCaptureTxId?: string;
    duplicateTxIds?: string[];
  };
  if (!chargeId || chargeId === p.txId || chargeId === p.checkoutId || chargeId === p.lateCaptureTxId) return false;
  return (p.duplicateTxIds ?? []).includes(chargeId);
}
