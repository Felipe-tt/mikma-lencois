/**
 * src/lib/orders/gravarTimeline.ts
 * Grava eventos do histórico separando o que o cliente pode ler (no pedido)
 * do que é só da equipe (orders/{id}/interno/custos). Ver timelineInterna.ts.
 *
 * Uso dentro de transação ou batch:
 *   tx.update(orderRef, { status, ...timelineNoPedido(tx, orderRef, evento) })
 */
import { FieldValue, type DocumentReference, type SetOptions } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { custosRef } from '@/lib/orders/custosInternos';
import { separarTimeline, type EventoTimeline } from '@/lib/orders/timelineInterna';

interface Gravador {
  set(ref: DocumentReference, data: Record<string, unknown>, opts: SetOptions): unknown;
}

/**
 * Grava a parte da equipe com `w` e devolve o campo timeline do pedido
 * (vazio quando o evento é só de operação).
 */
export function timelineNoPedido(
  w: Gravador,
  orderRef: DocumentReference,
  ...eventos: EventoTimeline[]
): { timeline?: FieldValue } {
  const { pedido, interno } = separarTimeline(eventos);
  if (interno.length) w.set(custosRef(orderRef), { timeline: FieldValue.arrayUnion(...interno) }, { merge: true });
  return pedido.length ? { timeline: FieldValue.arrayUnion(...pedido) } : {};
}

/** Evento avulso (fora de transação): pedido e parte da equipe num batch. */
export async function anotarTimeline(orderRef: DocumentReference, ...eventos: EventoTimeline[]): Promise<void> {
  const b = adminDb.batch();
  b.update(orderRef, { updatedAt: FieldValue.serverTimestamp(), ...timelineNoPedido(b, orderRef, ...eventos) });
  await b.commit();
}
