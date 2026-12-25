import { adminDb } from '@/lib/firebase/admin';
import { revalidarEstoqueDoPedido } from '@/lib/inventory/revalidarEstoque';
import { releaseCouponUse } from '@/lib/orders/couponUsage';
import { custosRef } from '@/lib/orders/custosInternos';
import { prepareReservationRelease } from '@/lib/orders/releaseReservation';

/**
 * Desfaz um pedido recém-criado cuja cobrança não chegou a existir (gateway
 * recusou ou não respondeu na criação): apaga o pedido e devolve a reserva de
 * estoque na MESMA transação, depois devolve o uso do cupom.
 *
 * Antes cada rota fazia isso em passos soltos, com a devolução do estoque sem
 * await: se a instância encerrasse no meio, o pedido sumia e a reserva ficava
 * presa para sempre (nenhum cron a encontrava mais). Só age se o pedido ainda
 * estiver aguardando pagamento, então chamar duas vezes não devolve em dobro.
 */
export async function rollbackUnpaidOrder(orderId: string): Promise<boolean> {
  const orderRef = adminDb.collection('orders').doc(orderId);
  const result = await adminDb.runTransaction(
    async (tx): Promise<{ code: string | null; uid?: string; items: unknown } | false> => {
      const snap = await tx.get(orderRef);
      if (!snap.exists) return false;
      const order = snap.data()!;
      if (order.status !== 'pending_payment') return false;
      const release = await prepareReservationRelease(tx, order.items);
      tx.delete(orderRef);
      tx.delete(custosRef(orderRef));
      release();
      return {
        code: (order.couponCode as string | undefined) ?? null,
        uid: order.userId as string | undefined,
        items: order.items,
      };
    },
  );
  if (result === false) return false;
  revalidarEstoqueDoPedido(result.items);
  await releaseCouponUse(result.code, result.uid);
  return true;
}
