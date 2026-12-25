import 'server-only';

import { adminDb } from '@/lib/firebase/admin';
import { COLLECTIONS } from '@/lib/platform/collections';

/** Registro de uma rotina (ops/{id}): última rodada, para a checagem diária. */
const opsDoc = (id: string) => adminDb.collection(COLLECTIONS.ops).doc(id);

export const getOpsSnap = (id: string) => opsDoc(id).get();

export async function saveOpsRun(id: string, data: Record<string, unknown>) {
  await opsDoc(id).set(data);
}

// ---------------------------------------------------------------------------
// manutenção

const maintenanceStatusDoc = () => adminDb.collection(COLLECTIONS.maintenance).doc('status');

export const getMaintenanceStatusSnap = () => maintenanceStatusDoc().get();

export async function mergeMaintenanceStatus(data: Record<string, unknown>) {
  await maintenanceStatusDoc().set(data, { merge: true });
}

/** Fila de quem espera a manutenção (id = HMAC do IP). */
const maintenanceQueueDoc = (docId: string) => adminDb.collection(COLLECTIONS.maintenanceQueue).doc(docId);

export const getMaintenanceQueueSnap = (docId: string) => maintenanceQueueDoc(docId).get();

/** Os 200 mais recentes da fila, para o painel. */
export const listMaintenanceQueue = () =>
  adminDb.collection(COLLECTIONS.maintenanceQueue).orderBy('enteredAt', 'desc').limit(200).get();

export async function setMaintenanceQueueEntry(docId: string, data: Record<string, unknown>) {
  await maintenanceQueueDoc(docId).set(data);
}

export async function updateMaintenanceQueueEntry(docId: string, data: Record<string, unknown>) {
  await maintenanceQueueDoc(docId).update(data);
}

export async function mergeMaintenanceQueueEntry(docId: string, data: Record<string, unknown>) {
  await maintenanceQueueDoc(docId).set(data, { merge: true });
}

/** Libera a fila inteira, em lotes de até 400 (o limite é 500 por batch). */
export async function releaseMaintenanceQueue(releasedBy: string) {
  const queueSnap = await adminDb.collection(COLLECTIONS.maintenanceQueue).get();
  for (let i = 0; i < queueSnap.docs.length; i += 400) {
    const batch = adminDb.batch();
    queueSnap.docs.slice(i, i + 400).forEach(d =>
      batch.update(d.ref, {
        released: true,
        releasedAt: new Date().toISOString(),
        releasedBy,
      }),
    );
    await batch.commit();
  }
}

/** Apaga a fila inteira, em lotes de até 400. */
export async function clearMaintenanceQueue() {
  const queueSnap = await adminDb.collection(COLLECTIONS.maintenanceQueue).get();
  for (let i = 0; i < queueSnap.docs.length; i += 400) {
    const batch = adminDb.batch();
    queueSnap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
}
