import { FieldValue, type Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { expandStockLines } from '@/lib/orderStockLines';

type OrderItem = { productId: string; sku: string; quantity: number; swapSku?: string; swapQtyPerUnit?: number };

/**
 * Devolve ao estoque a reserva de um pedido ainda não pago, dentro da
 * transação. O Firestore exige as leituras antes das escritas: esta função
 * lê o estoque agora e devolve a escrita, para chamar depois de atualizar o
 * pedido. SKU sem documento de estoque fica de fora.
 */
export async function prepareReservationRelease(tx: Transaction, items: unknown): Promise<() => void> {
  const lines = expandStockLines((items ?? []) as OrderItem[]);
  const refs = lines.map(line => adminDb.collection('inventory').doc(line.sku));
  const snaps = refs.length > 0 ? await tx.getAll(...refs) : [];
  return () => lines.forEach((line, i) => {
    if (!snaps[i].exists) return;
    tx.update(refs[i], { reserved: FieldValue.increment(-line.quantity), updatedAt: FieldValue.serverTimestamp() });
  });
}

/** Para quando não há reserva a devolver (ex.: PIX vencido já liberou). */
export const NO_RELEASE = () => {};
