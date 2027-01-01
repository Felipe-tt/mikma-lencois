import { notifyOrderCancelled } from '@/lib/email/cancelledEmail';
import { revalidateOrderStock } from '@/lib/inventory/revalidateStock';
import { CARD_REFUSED_NOTE } from '@/lib/orders/constants';
import { releaseCouponUse } from '@/lib/orders/couponUsage';
import { cancelOrderByCustomer } from '@/lib/orders/repository.server';

/**
 * O banco recusou o cartão depois da análise: cancela o pedido, devolve o
 * estoque e o cupom e avisa por e-mail. Antes ele ficava "em conferência" até
 * a limpeza de 48 h, com as peças reservadas.
 */
export async function cancelRefusedCard(orderId: string, uid: string): Promise<void> {
  const order = await cancelOrderByCustomer(orderId, uid, CARD_REFUSED_NOTE);
  revalidateOrderStock(order.items);
  await releaseCouponUse(order.couponCode as string | undefined, uid);
  await notifyOrderCancelled(orderId, order, { refund: false, reason: 'O banco não aprovou o cartão.' });
}
