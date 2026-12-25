import 'server-only';

import { adminDb } from '@/lib/firebase/admin';
import { COLLECTIONS } from '@/lib/platform/collections';

export const returnDoc = (returnId: string) => adminDb.collection(COLLECTIONS.returns).doc(returnId);

/** Trocas e devoluções de um pedido (poucas por pedido, sem índice composto). */
export const listReturnsOfOrder = (orderId: string) =>
  adminDb.collection(COLLECTIONS.returns).where('orderId', '==', orderId).get();

/**
 * Cria a troca pedida pelo cliente se o pedido ainda tem o mesmo número de
 * trocas lido antes: dois envios juntos (toque duplo, duas abas) passavam
 * os dois pela checagem e abriam duas trocas das mesmas peças, cada uma com
 * o seu estorno. Devolve o id criado, ou null se outra troca entrou antes.
 */
export async function createReturnIfUnchanged(
  orderId: string,
  previousSize: number,
  data: Record<string, unknown>,
): Promise<string | null> {
  const ref = adminDb.collection(COLLECTIONS.returns).doc();
  const criada = await adminDb.runTransaction(async tx => {
    const agora = await tx.get(adminDb.collection(COLLECTIONS.returns).where('orderId', '==', orderId));
    if (agora.size !== previousSize) return false;
    tx.create(ref, data);
    return true;
  });
  return criada ? ref.id : null;
}
