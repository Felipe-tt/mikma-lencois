import type { NfeRecord } from './types';

/** O que o link precisa da nota. */
type DocRecord = Pick<NfeRecord, 'docToken' | 'status' | 'environment'>;

/**
 * Link assinado da DANFE (PDF) ou do XML de uma nota autorizada. `returnKey`:
 * a nota de devolução daquela troca (a assinatura é a do pedido).
 */
export function nfeDocUrl(
  orderId: string,
  rec: DocRecord | undefined,
  docType: 'danfe' | 'xml',
  returnKey?: string,
): string | null {
  if (!rec?.docToken || (rec.status !== 'autorizada' && rec.status !== 'cancelada')) return null;
  const q = new URLSearchParams({ o: orderId, e: rec.environment, t: rec.docToken, tipo: docType });
  if (returnKey) q.set('d', returnKey);
  return `/api/nfe/documento?${q}`;
}
