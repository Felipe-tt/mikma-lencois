/** Constantes dos pedidos sem dependência de servidor, para o cliente importar. */

/** Custos internos ficam em orders/{id}/interno/custos (ver internalCosts.ts). */
export const COSTS_COLLECTION = 'interno';
export const COSTS_DOC = 'custos';

/** Estorno sem resposta da AbacatePay: depois disto dá para tentar de novo. */
export const REFUND_CLAIM_MS = 5 * 60_000;

/** Motivo gravado quando o banco recusa o cartão depois da análise. */
export const CARD_REFUSED_NOTE = 'Cartão não aprovado pelo banco';
