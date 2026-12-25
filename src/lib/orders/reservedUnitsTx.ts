import { FieldValue, type Transaction } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { ORDER_CPF_FIELD } from '@/lib/orders/couponUsage';
import { donasDosCpfs } from '@/lib/orders/cpfDono';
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

export interface PendingUnits {
  /** Peças em pedidos aguardando pagamento deste cliente (conta e CPF). */
  units: number;
  /** Quantas dessas peças estão em pedidos de outras contas (pelo CPF). */
  otherAccountUnits: number;
  /** Grava a trava. Chamar depois de todas as leituras da transação. */
  lock: () => void;
}

/**
 * Lê, na transação, as peças reservadas pelo cliente em pedidos não pagos:
 * da conta e de qualquer conta com o mesmo CPF (cpfHash gravado no pedido).
 * excludeOrderId: o pedido que está sendo reativado (regenerate-pix).
 * Sem tx: só a conferência prévia (fora da transação, sem trava).
 *
 * A conta dona do CPF (lib/orders/cpfDono.ts) conta só os próprios
 * pedidos: os de outras contas com o mesmo CPF não a travam. Sem isso,
 * quem sabia o CPF dela gravava no próprio perfil e abria pedidos sem
 * pagar até o teto, e a dona ficava sem comprar por 48h. As outras contas
 * continuam somando os pedidos de todas com o mesmo CPF (a dona inclusa).
 */
export async function pendingUnitsInTx(
  tx: Transaction | null,
  uid: string,
  cpfHashes: Array<string | null | undefined>,
  excludeOrderId?: string,
): Promise<PendingUnits> {
  const allHashes = [...new Set(cpfHashes.filter((h): h is string => typeof h === 'string' && h.length > 0))];
  const lockRefs = [uid, ...allHashes.map(h => `cpf_${h}`)].map(id => adminDb.collection(RESERVA_LOCKS).doc(id));
  const orders = adminDb.collection('orders');
  const [, donas] = await Promise.all([
    tx ? Promise.all(lockRefs.map(ref => tx.get(ref))) : null,
    donasDosCpfs(tx, allHashes),
  ]);
  const hashes = allHashes.filter(h => donas.get(h) !== uid);
  // Cliente real tem 1 ou 2 pendentes; 50 por consulta sobra.
  const queries = [
    orders.where('userId', '==', uid).where('status', '==', PENDING).limit(50),
    ...hashes.map(h => orders.where(ORDER_CPF_FIELD, '==', h).where('status', '==', PENDING).limit(50)),
  ];
  const snaps = await Promise.all(queries.map(q => (tx ? tx.get(q) : q.get())));
  const byOrder = new Map<string, { units: number; own: boolean }>();
  for (const snap of snaps) {
    for (const d of snap.docs) {
      if (d.id !== excludeOrderId) byOrder.set(d.id, { units: unitsOf(d.get('items')), own: d.get('userId') === uid });
    }
  }
  const all = [...byOrder.values()];
  const units = all.reduce((a, b) => a + b.units, 0);
  const otherAccountUnits = all.filter(o => !o.own).reduce((a, b) => a + b.units, 0);
  return {
    units,
    otherAccountUnits,
    lock: () => {
      if (!tx) return;
      const expireAt = new Date(Date.now() + LOCK_TTL_MS);
      for (const ref of lockRefs) tx.set(ref, { at: FieldValue.serverTimestamp(), expireAt });
    },
  };
}
