import 'server-only';

import { adminDb } from '@/lib/firebase/admin';
import { ordersCollection } from '@/lib/orders/repository.server';
import { COLLECTIONS } from '@/lib/platform/collections';

/** Pedidos com a nota do campo `field` num status (até `limit`). */
export const listOrdersByNfeStatus = (field: string, status: string, limit: number) =>
  ordersCollection().where(`${field}.status`, '==', status).limit(limit).get();

/**
 * Desde quando os pagamentos marcam nfePendente (stats/nfe-cron): gravado
 * na primeira rodada, com `desdeSeNovo`.
 */
export async function nfeMarkerSince(sinceIfNew: () => number): Promise<number> {
  const ref = adminDb.collection(COLLECTIONS.stats).doc('nfe-cron');
  const snap = await ref.get();
  const saved = snap.get('marcadorDesde') as number | undefined;
  if (typeof saved === 'number') return saved;
  const since = sinceIfNew();
  await ref.set({ marcadorDesde: since }, { merge: true });
  return since;
}
