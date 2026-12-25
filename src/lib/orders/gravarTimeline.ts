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
import { costsRef } from '@/lib/orders/custosInternos';
import { splitTimeline, type TimelineEvent } from '@/lib/orders/timelineInterna';

interface Writer {
  set(ref: DocumentReference, data: Record<string, unknown>, opts: SetOptions): unknown;
}

/**
 * Grava a parte da equipe com `w` e devolve o campo timeline do pedido
 * (vazio quando o evento é só de operação).
 */
export function timelineOnOrder(
  w: Writer,
  orderRef: DocumentReference,
  ...entries: TimelineEvent[]
): { timeline?: FieldValue } {
  const { pedido, interno } = splitTimeline(entries);
  if (interno.length) w.set(costsRef(orderRef), { timeline: FieldValue.arrayUnion(...interno) }, { merge: true });
  return pedido.length ? { timeline: FieldValue.arrayUnion(...pedido) } : {};
}

/** Evento avulso (fora de transação): pedido e parte da equipe num batch. */
export async function addTimeline(orderRef: DocumentReference, ...entries: TimelineEvent[]): Promise<void> {
  const b = adminDb.batch();
  b.update(orderRef, { updatedAt: FieldValue.serverTimestamp(), ...timelineOnOrder(b, orderRef, ...entries) });
  await b.commit();
}
