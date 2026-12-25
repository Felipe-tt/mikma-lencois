import { adminDb } from '@/lib/firebase/admin';

/** Status em que o pedido já foi pago (ou segue depois do pagamento). */
const PAID_STATUSES = ['paid', 'preparing', 'shipped', 'delivered'];

export const CPF_LOCKED_MESSAGE =
  'O CPF não pode ser trocado depois da primeira compra. Se precisar corrigir, fale com a loja.';

/**
 * O CPF da conta fica travado depois da primeira compra paga. Sem isso,
 * bastava trocar o CPF do perfil para o cupom de primeira compra (contado
 * pelo HMAC do CPF, ver lib/orders/couponUsage.ts) valer de novo para o CPF
 * antigo em outra conta.
 *
 * Conta também o pedido pago e depois cancelado ou estornado
 * (payment.paidAt) e o pago depois de expirar (lateCaptureTxId). Consulta
 * na hora da gravação: nada a migrar.
 *
 * Cada consulta lê no máximo um pedido: o orderBy deixa de fora o pedido
 * sem o campo (índices userId + status + campo em firestore.indexes.json).
 * Os dois campos só são gravados com valor (data do servidor e id da
 * cobrança), então ter o campo é o mesmo que ele estar preenchido.
 */
export async function hasEverPaidOrder(uid: string): Promise<boolean> {
  const orders = adminDb.collection('orders').where('userId', '==', uid);
  const paid = await orders.where('status', 'in', PAID_STATUSES).limit(1).get();
  if (!paid.empty) return true;
  const ended = orders.where('status', 'in', ['cancelled', 'payment_expired']);
  const fields = ['payment.paidAt', 'payment.lateCaptureTxId'];
  try {
    const found = await Promise.all(
      fields.map(async field => {
        const snap = await ended.orderBy(field).limit(1).get();
        return snap.docs.some(d => !!d.get(field));
      }),
    );
    return found.some(Boolean);
  } catch (err) {
    // Índice ainda sendo criado logo depois do deploy (FAILED_PRECONDITION):
    // lê os encerrados todos, como antes, para o perfil não dar erro.
    if ((err as { code?: unknown }).code !== 9) throw err;
    const all = await ended.get();
    return all.docs.some(d => fields.some(f => !!d.get(f)));
  }
}
