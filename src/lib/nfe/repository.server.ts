import 'server-only';

import { adminDb } from '@/lib/firebase/admin';
import { ordersCollection } from '@/lib/orders/repository.server';
import { COLLECTIONS } from '@/lib/platform/collections';

const cronDoc = () => adminDb.collection(COLLECTIONS.stats).doc('nfe-cron');

/** Pedidos com a nota do campo `field` num status (até `limit`). */
export const listOrdersByNfeStatus = (field: string, status: string, limit: number) =>
  ordersCollection().where(`${field}.status`, '==', status).limit(limit).get();

/**
 * Desde quando os pagamentos marcam nfePendente (stats/nfe-cron): gravado
 * na primeira rodada, com `sinceIfNew`.
 */
export async function nfeMarkerSince(sinceIfNew: () => number): Promise<number> {
  const saved = (await cronDoc().get()).get('marcadorDesde') as number | undefined;
  if (typeof saved === 'number') return saved;
  const since = sinceIfNew();
  await cronDoc().set({ marcadorDesde: since }, { merge: true });
  return since;
}

/** Certificado, na visão da rotina: último aviso dado e quando venceu sem outro no lugar. */
interface CertificateState {
  avisoCertificado?: string;
  certificadoVenceuEm?: number;
}

export const loadCertificateState = async (): Promise<CertificateState> => (await cronDoc().get()).data() ?? {};
export const saveCertificateState = (patch: CertificateState) => cronDoc().set(patch, { merge: true });
