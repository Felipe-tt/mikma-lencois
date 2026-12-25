import 'server-only';

import { adminDb } from '@/lib/firebase/admin';
import { COLLECTIONS } from '@/lib/platform/collections';

/** Registro de uma rotina (ops/{id}): última rodada, para a checagem diária. */
const opsDoc = (id: string) => adminDb.collection(COLLECTIONS.ops).doc(id);

export const getOpsSnap = (id: string) => opsDoc(id).get();

export async function saveOpsRun(id: string, data: Record<string, unknown>) {
  await opsDoc(id).set(data);
}
