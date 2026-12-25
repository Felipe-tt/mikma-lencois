/** Tipos das trocas sem dependência de servidor, para o cliente importar. */

/** Custos internos da coleta (returns/{id}/interno/custos, ver custosTroca.ts). */
export interface ReturnCosts {
  /** Corrida a que o custo se refere (a coleta atual da troca). */
  coletaDeliveryId?: string;
  coletaFeeCents?: number;
  coletaSandbox?: boolean;
}
