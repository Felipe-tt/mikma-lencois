/**
 * src/lib/returns/custosTroca.ts
 * Custo da coleta da troca pela Uber (valor da corrida e se foi teste), que
 * o cliente não pode ver. O dono lê returns/{id} direto pelo Firestore e a
 * regra não esconde campo, então esses dados ficam em
 * returns/{id}/interno/custos: só a equipe lê, só o servidor grava. Mesmo
 * padrão dos pedidos (lib/orders/custosInternos.ts).
 *
 * Trocas de antes da mudança ainda têm feeCents e sandbox em coletaUber:
 * quem lê junta os dois com coletaComCustos (o documento novo vale mais).
 */
import type { DocumentReference } from 'firebase-admin/firestore';

import { CUSTOS_COLLECTION, CUSTOS_DOC } from '@/lib/orders/custosInternos';

export { CUSTOS_COLLECTION, CUSTOS_DOC };

export interface CustosTroca {
  /** Corrida a que o custo se refere (a coleta atual da troca). */
  coletaDeliveryId?: string;
  coletaFeeCents?: number;
  coletaSandbox?: boolean;
}

/** Documento de custos de uma troca (Admin SDK). */
export function custosTrocaRef(returnRef: DocumentReference): DocumentReference {
  return returnRef.collection(CUSTOS_COLLECTION).doc(CUSTOS_DOC);
}

/** O que vai para os custos internos quando o entregador é chamado. */
export function custosDaColeta(deliveryId: string, feeCents: number | undefined, sandbox: boolean): CustosTroca {
  return {
    coletaDeliveryId: deliveryId,
    coletaSandbox: sandbox,
    ...(typeof feeCents === 'number' && Number.isFinite(feeCents) ? { coletaFeeCents: feeCents } : {}),
  };
}

interface ColetaBase {
  deliveryId?: string;
  feeCents?: number;
  sandbox?: boolean;
}

/**
 * Coleta da troca com o custo por cima. Só vale o custo da mesma corrida;
 * sem ele, fica o que a troca antiga tinha gravado em coletaUber.
 */
export function coletaComCustos<C extends ColetaBase>(
  coleta: C | null | undefined,
  custos: CustosTroca | null | undefined,
): C | undefined {
  if (!coleta) return undefined;
  if (!custos?.coletaDeliveryId || custos.coletaDeliveryId !== coleta.deliveryId) return coleta;
  const out: C = { ...coleta };
  if (typeof custos.coletaFeeCents === 'number' && Number.isFinite(custos.coletaFeeCents)) {
    out.feeCents = custos.coletaFeeCents;
  }
  if (typeof custos.coletaSandbox === 'boolean') out.sandbox = custos.coletaSandbox;
  return out;
}
