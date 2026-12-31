const HOUR_MS = 60 * 60 * 1000;

/** Só o que decide o prazo: o pedido da peça nova de uma troca tem `troca`. */
interface WindowOrder {
  troca?: unknown;
}

/**
 * Tempo que um pedido espera o pagamento antes de ser cancelado. A peça nova
 * de uma troca espera mais: a pessoa ainda está mandando a antiga de volta, e
 * em 48h o pedido sumia antes de o pacote chegar na loja.
 */
export const paymentWindowMs = (order: WindowOrder) => (order.troca ? 7 * 24 : 48) * HOUR_MS;

export const paymentWindowLabel = (order: WindowOrder) => (order.troca ? '7 dias' : '48 horas');
