import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { orderStockLines } from '@/lib/inventory/orderStockLines';
import { orderStockLog } from '@/lib/inventory/stockHistory';
import { timelineNoPedido } from '@/lib/orders/gravarTimeline';
import { orderDoc } from '@/lib/orders/repository.server';
import { COLLECTIONS } from '@/lib/platform/collections';
import { sellerNotifications } from '@/lib/push/repository.server';

/** Estoque de um SKU: inventory/{sku}. */
export const inventoryDoc = (sku: string) => adminDb.collection(COLLECTIONS.inventory).doc(sku);

// ---------------------------------------------------------------------------
// auditoria de reservas (painel)

/** Itens de todos os pedidos aguardando pagamento (só o campo items). */
export function listPendingOrderItems() {
  return adminDb.collection(COLLECTIONS.orders).where('status', '==', 'pending_payment').select('items').get();
}

/** Todo o estoque, sem o histórico: só o que a conta da reserva usa. */
export function listInventoryReserved() {
  return adminDb.collection(COLLECTIONS.inventory).select('productId', 'reserved').get();
}

/**
 * Cancelados com payment.paidAt. O orderBy deixa de fora o pedido sem
 * paidAt (o Firestore não devolve documento sem o campo ordenado). Usa o
 * índice status + payment.paidAt do painel.
 */
export function listCancelledPaidOrders() {
  return adminDb
    .collection(COLLECTIONS.orders)
    .where('status', '==', 'cancelled')
    .orderBy('payment.paidAt', 'desc')
    .select('cancelledBy', 'cancelledAt', 'payment.paidAt', 'totalCents')
    .get();
}

/**
 * Grava a reserva certa de um SKU numa transação que relê o valor e só
 * escreve se ainda for o que a auditoria viu. Devolve o produto corrigido,
 * ou false quando pulou.
 */
export function fixReservedIfUnchanged(
  m: { sku: string; currentReserved: number; expectedReserved: number },
  now: string,
  by: string,
): Promise<false | { productId: unknown }> {
  const ref = inventoryDoc(m.sku);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;

    const current = (snap.data()?.reserved ?? 0) as number;
    // Estado mudou entre a leitura da auditoria e agora (pedido novo
    // reservou, webhook liberou, etc). Pular: na proxima rodada a
    // auditoria pega o valor ja atualizado.
    if (current !== m.currentReserved) return false;
    if (current === m.expectedReserved) return false;

    tx.update(ref, {
      reserved: m.expectedReserved,
      updatedAt: FieldValue.serverTimestamp(),
      history: FieldValue.arrayUnion({
        // 'adjust': correção de RESERVA, não entrada/saída de peças. Como
        // 'in'/'out' o "desfazer" do painel mexia na quantidade (criando
        // estoque fantasma) e a correção contava como venda do dia.
        type: 'adjust',
        quantity: Math.abs(m.expectedReserved - current),
        reason: `Auditoria: reserva corrigida de ${current} para ${m.expectedReserved}`,
        date: now,
        by,
      }),
    });
    return { productId: snap.data()?.productId as unknown };
  });
}

// ---------------------------------------------------------------------------
// pacote de pedido cancelado que voltou para a loja (painel)

/**
 * Devolve as peças do pedido ao estoque uma vez só: a transação confere e
 * limpa `restockPending`, então clique duplo não soma em dobro. Lança
 * Error('NOT_FOUND' | 'NOTHING_PENDING'). Devolve os itens do pedido.
 */
export function restockReturnedPackage(orderId: string, who: string, now: string): Promise<unknown> {
  const ref = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('NOT_FOUND');
    const order = snap.data()!;
    if (order.status !== 'cancelled' || order.restockPending !== true) throw new Error('NOTHING_PENDING');
    const lines = orderStockLines(order.items);
    const invRefs = lines.map(l => inventoryDoc(l.sku));
    const invSnaps = invRefs.length ? await tx.getAll(...invRefs) : [];
    tx.update(ref, {
      restockPending: false,
      restockedAt: now,
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineNoPedido(tx, ref, {
        status: 'cancelled',
        at: now,
        note: `Pacote de volta na loja: peças devolvidas ao estoque por ${who}.`,
      }),
    });
    lines.forEach((line, i) => {
      if (!invSnaps[i].exists) return;
      tx.update(invRefs[i], {
        quantity: FieldValue.increment(line.quantity),
        history: FieldValue.arrayUnion(orderStockLog(orderId, 'order_cancel', line.quantity, i, now)),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
    return order.items;
  });
}

// ---------------------------------------------------------------------------
// estoque baixo (cron)

/** Todo o estoque, sem o histórico de movimentações. */
export const listInventoryLevels = () =>
  adminDb
    .collection(COLLECTIONS.inventory)
    .select('productId', 'sku', 'variant', 'quantity', 'reserved', 'lowStockThreshold')
    .get();

const stockAlertDoc = (sku: string) => adminDb.collection(COLLECTIONS.stockAlerts).doc(sku);

export const listStockAlerts = () => adminDb.collection(COLLECTIONS.stockAlerts).get();

export async function mergeStockAlert(sku: string, data: Record<string, unknown>) {
  await stockAlertDoc(sku).set(data, { merge: true });
}

const lowStockNotification = (sku: string) => sellerNotifications().doc(`low_stock:${sku}`);

/**
 * Apaga alertas de SKUs que voltaram a ficar saudáveis e o aviso do sino de
 * cada um. 2 operações por SKU e o lote aceita no máximo 500: em lotes de 200.
 */
export async function deleteRecoveredStockAlerts(docs: FirebaseFirestore.QueryDocumentSnapshot[]) {
  for (let i = 0; i < docs.length; i += 200) {
    const batch = adminDb.batch();
    for (const doc of docs.slice(i, i + 200)) {
      batch.delete(doc.ref);
      batch.delete(lowStockNotification(doc.id));
    }
    await batch.commit();
  }
}

/** Avisos antigos de estoque baixo, um por SKU no sino, em lotes de 400. */
export async function deleteLowStockNotifications(skus: string[]) {
  for (let i = 0; i < skus.length; i += 400) {
    const batch = adminDb.batch();
    for (const sku of skus.slice(i, i + 400)) batch.delete(lowStockNotification(sku));
    await batch.commit();
  }
}
