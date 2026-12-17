import { adminDb } from '@/lib/firebase/admin';

/** Status em que o pedido já foi pago (ou segue depois do pagamento). */
const PAID_STATUSES = ['paid', 'preparing', 'shipped', 'delivered'];

export const CPF_LOCKED_MESSAGE = 'O CPF não pode ser trocado depois da primeira compra. Se precisar corrigir, fale com a loja.';

/**
 * O CPF da conta fica travado depois da primeira compra paga. Sem isso,
 * bastava trocar o CPF do perfil para o cupom de primeira compra (contado
 * pelo HMAC do CPF, ver lib/orders/couponUsage.ts) valer de novo para o CPF
 * antigo em outra conta.
 *
 * Conta também o pedido pago e depois cancelado ou estornado
 * (payment.paidAt) e o pago depois de expirar (lateCaptureTxId). Consulta
 * na hora da gravação: nada a migrar.
 */
export async function hasEverPaidOrder(uid: string): Promise<boolean> {
  const orders = adminDb.collection('orders').where('userId', '==', uid);
  const paid = await orders.where('status', 'in', PAID_STATUSES).limit(1).get();
  if (!paid.empty) return true;
  const ended = await orders.where('status', 'in', ['cancelled', 'payment_expired']).get();
  return ended.docs.some(d => {
    const p = (d.get('payment') ?? {}) as { paidAt?: unknown; lateCaptureTxId?: unknown };
    return !!p.paidAt || !!p.lateCaptureTxId;
  });
}
