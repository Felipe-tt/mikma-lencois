import { FieldValue, type Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { ORDER_CPF_FIELD } from '@/lib/orders/couponUsage';
import { unitsOf } from '@/lib/orders/reservedUnits';

/**
 * Trava por cliente (conta e CPF) para o teto de peças reservadas. Consulta
 * lida na transação não garante que outro pedido criado ao mesmo tempo
 * apareça: os dois pedidos simultâneos leriam "0 peças pendentes" e
 * passariam juntos. Gravar este documento nas duas transações faz uma delas
 * rodar de novo e já ver o pedido da outra. Sem dado pessoal (o id é o uid
 * ou o HMAC do CPF); expireAt deixa o TTL apagar depois.
 */
export const RESERVA_LOCKS = 'reservaCliente';
const LOCK_TTL_MS = 3 * 24 * 60 * 60 * 1000;

/** Ainda não pagos: reservam estoque. */
const PENDING = 'pending_payment';

export type PendingUnits = {
  /** Peças em pedidos aguardando pagamento deste cliente (conta e CPF). */
  units: number;
  /** Grava a trava. Chamar depois de todas as leituras da transação. */
  lock: () => void;
};

/**
 * Lê, na transação, as peças reservadas pelo cliente em pedidos não pagos:
 * da conta e de qualquer conta com o mesmo CPF (cpfHash gravado no pedido).
 * excludeOrderId: o pedido que está sendo reativado (regenerate-pix).
 * Sem tx: só a conferência prévia (fora da transação, sem trava).
 */
export async function pendingUnitsInTx(tx: Transaction | null, uid: string, cpfHashes: Array<string | null | undefined>, excludeOrderId?: string): Promise<PendingUnits> {
  const hashes = [...new Set(cpfHashes.filter((h): h is string => typeof h === 'string' && h.length > 0))];
  const lockRefs = [uid, ...hashes.map(h => `cpf_${h}`)].map(id => adminDb.collection(RESERVA_LOCKS).doc(id));
  const orders = adminDb.collection('orders');
  // Cliente real tem 1 ou 2 pendentes; 50 por consulta sobra.
  const queries = [
    orders.where('userId', '==', uid).where('status', '==', PENDING).limit(50),
    ...hashes.map(h => orders.where(ORDER_CPF_FIELD, '==', h).where('status', '==', PENDING).limit(50)),
  ];
  const [, snaps] = await Promise.all([
    tx ? Promise.all(lockRefs.map(ref => tx.get(ref))) : null,
    Promise.all(queries.map(q => (tx ? tx.get(q) : q.get()))),
  ]);
  const byOrder = new Map<string, number>();
  for (const snap of snaps) {
    for (const d of snap.docs) {
      if (d.id !== excludeOrderId) byOrder.set(d.id, unitsOf(d.get('items')));
    }
  }
  const units = [...byOrder.values()].reduce((a, b) => a + b, 0);
  return {
    units,
    lock: () => {
      if (!tx) return;
      const expireAt = new Date(Date.now() + LOCK_TTL_MS);
      for (const ref of lockRefs) tx.set(ref, { at: FieldValue.serverTimestamp(), expireAt });
    },
  };
}
