/**
 * src/lib/shipping/uberRefundReasons.ts
 * Lista separada de lib/shipping/uberDirect.ts para o formulário do painel usar sem
 * levar o cliente da API (e as credenciais) para o navegador.
 */

/** Motivos aceitos (doc: Refund Submission API, RefundReason) que cabem numa loja de enxoval. */
export const UBER_REFUND_REASONS = {
  uber_never_received_order: 'O cliente não recebeu, mas aparece como entregue',
  uber_entire_order_wrong: 'O cliente recebeu um pedido completamente errado',
  uber_missing_items: 'Faltou item na entrega',
  uber_damaged_item: 'Item chegou danificado',
  uber_order_delivered_late: 'Entregue fora do horário previsto',
  uber_never_pick_up: 'O entregador nunca buscou na loja',
  uber_courier_cancelled: 'O entregador cancelou e não houve volta',
  uber_return_trip_issue: 'O pacote de volta nunca chegou na loja',
} as const;
export type UberRefundReason = keyof typeof UBER_REFUND_REASONS;
