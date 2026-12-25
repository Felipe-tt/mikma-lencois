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

import { COSTS_COLLECTION, COSTS_DOC } from '@/lib/orders/constants';
import type { ReturnCosts } from '@/lib/returns/types';

/** Documento de custos de uma troca (Admin SDK). */
export function returnCostsRef(returnRef: DocumentReference): DocumentReference {
  return returnRef.collection(COSTS_COLLECTION).doc(COSTS_DOC);
}

/** O que vai para os custos internos quando o entregador é chamado. */
export function pickupCosts(deliveryId: string, feeCents: number | undefined, sandbox: boolean): ReturnCosts {
  return {
    coletaDeliveryId: deliveryId,
    coletaSandbox: sandbox,
    ...(typeof feeCents === 'number' && Number.isFinite(feeCents) ? { coletaFeeCents: feeCents } : {}),
  };
}

interface PickupBase {
  deliveryId?: string;
  feeCents?: number;
  sandbox?: boolean;
}

/**
 * Coleta da troca com o custo por cima. Só vale o custo da mesma corrida;
 * sem ele, fica o que a troca antiga tinha gravado em coletaUber.
 */
export function pickupWithCosts<C extends PickupBase>(
  pickup: C | null | undefined,
  costs: ReturnCosts | null | undefined,
): C | undefined {
  if (!pickup) return undefined;
  if (!costs?.coletaDeliveryId || costs.coletaDeliveryId !== pickup.deliveryId) return pickup;
  const out: C = { ...pickup };
  if (typeof costs.coletaFeeCents === 'number' && Number.isFinite(costs.coletaFeeCents)) {
    out.feeCents = costs.coletaFeeCents;
  }
  if (typeof costs.coletaSandbox === 'boolean') out.sandbox = costs.coletaSandbox;
  return out;
}
