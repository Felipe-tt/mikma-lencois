import { FieldValue, type Transaction } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { cpfOwners } from '@/lib/orders/cpfOwner';
import type { CouponCustomerUsage } from '@/lib/payments/orderPricing';
import { cpfBlindIndex, readPii } from '@/lib/platform/piiCrypto';
import { onlyDigits } from '@/lib/shared/masks';

/** Status de pedido que contam como compra paga (para "só na primeira compra"). */
const PAID_STATUSES = ['paid', 'preparing', 'shipped', 'delivered'];

/** Usos do cupom por cliente: coupons/{code}/clientes/{uid} { usos }. */
const couponCustomerRef = (code: string, uid: string) =>
  adminDb.collection('coupons').doc(code).collection('clientes').doc(uid);

/**
 * HMAC do CPF de quem comprou, gravado no pedido quando o perfil dono do
 * CPF deixa de existir (convidado juntado a uma conta em merge-guest). Sem
 * ele a compra sumia da busca por CPF e o cupom de primeira compra valia
 * de novo numa conta nova com o mesmo CPF. Fica como os usos cpf_ do cupom
 * (contra fraude, dito na política de privacidade).
 */
export const ORDER_CPF_FIELD = 'cpfHash';

async function hasPaidOrder(uid: string): Promise<boolean> {
  const snap = await adminDb
    .collection('orders')
    .where('userId', '==', uid)
    .where('status', 'in', PAID_STATUSES)
    .limit(1)
    .get();
  return !snap.empty;
}

/**
 * O cliente já tem pedido pago? Fora da transação (consulta). Conta também
 * as outras contas com o mesmo CPF (cpfHash, o índice cego do CPF): sem
 * isso, uma conta nova com o mesmo CPF usava de novo o cupom de primeira
 * compra.
 */
export async function customerHasPaidOrder(uid: string): Promise<boolean> {
  if (await hasPaidOrder(uid)) return true;
  // Mesma busca do detector de golpe (lib/orders/risk.ts): pelo HMAC do CPF
  // e, enquanto houver perfis antigos em claro, pelo campo cpf.
  const users = adminDb.collection('users');
  const cpf = onlyDigits(readPii((await users.doc(uid).get()).data()).cpf);
  if (cpf.length !== 11) return false;
  const hash = process.env.PII_ENCRYPTION_KEY ? cpfBlindIndex(cpf) : null;
  const [byHash, byPlain, ordersByHash] = await Promise.all([
    hash ? users.where('cpfHash', '==', hash).limit(10).get() : { docs: [] },
    users.where('cpf', '==', cpf).limit(10).get(),
    // Pedido com o CPF gravado nele (ORDER_CPF_FIELD): o convidado que
    // comprou com este CPF e foi juntado a uma conta com outro CPF. Só os
    // pagos: com o filtro de status depois do limite, 20 pedidos cancelados
    // com o mesmo CPF escondiam a compra paga e o cupom valia de novo.
    hash
      ? adminDb
          .collection('orders')
          .where(ORDER_CPF_FIELD, '==', hash)
          .where('status', 'in', PAID_STATUSES)
          .limit(1)
          .get()
      : { docs: [] },
  ]);
  if (ordersByHash.docs.length > 0) return true;
  const others = new Set([...byHash.docs, ...byPlain.docs].map(d => d.id).filter(id => id !== uid));
  for (const id of others) {
    if (await hasPaidOrder(id)) return true;
  }
  return false;
}

/** Prefixo da chave do CPF (HMAC) em coupons/{code}/clientes. */
export const CPF_KEY_PREFIX = 'cpf_';

/** Só o CPF soma entre contas. Chaves email_ antigas são ignoradas. */
const isCpfKey = (k: unknown): k is string =>
  typeof k === 'string' && k.startsWith(CPF_KEY_PREFIX) && k.length > CPF_KEY_PREFIX.length;

/**
 * Outra chave do mesmo cliente para o limite do cupom, além do uid: o CPF
 * do perfil em HMAC (nada em claro). Sem ela, cada conta nova (convidado é
 * de graça) recomeçava o "1 uso por cliente". Fica guardada mesmo depois
 * de a conta ser excluída, contra fraude (dito na política de privacidade).
 * Sem a chave de PII ou se a leitura falhar, fica só o uid (como antes).
 */
export async function customerCouponKeys(uid: string): Promise<string[]> {
  if (!process.env.PII_ENCRYPTION_KEY) return [];
  try {
    const profile = await adminDb.collection('users').doc(uid).get();
    const cpf = onlyDigits(readPii(profile.data()).cpf);
    return cpf.length === 11 ? [`${CPF_KEY_PREFIX}${cpfBlindIndex(cpf)}`] : [];
  } catch (err) {
    console.error('[coupon] falha ao ler o CPF do cliente', err);
    return [];
  }
}

/**
 * Uso do cupom por este cliente: o maior entre a conta e o CPF, que soma
 * os usos de todas as contas com o mesmo CPF.
 * Dentro de uma transação quando `tx` vem. `keys` já calculadas evitam ler
 * o perfil de novo (e são as mesmas que consumeCouponUse grava).
 *
 * A conta dona do CPF (lib/orders/cpfOwner.ts) conta só os próprios usos:
 * outra conta que gravou o CPF dela e usou o cupom não gasta o limite da
 * dona. As outras contas continuam somando os usos do CPF.
 */
export async function couponCustomerUsage(
  code: string,
  uid: string,
  tx?: Transaction,
  hasPaidOrder?: boolean,
  keys?: string[],
): Promise<CouponCustomerUsage> {
  const cpfKeys = (keys ?? (await customerCouponKeys(uid))).filter(isCpfKey);
  const ids = [uid, ...cpfKeys];
  const refs = ids.map(id => couponCustomerRef(code, id));
  const [snaps, paid, owners] = await Promise.all([
    Promise.all(refs.map(ref => (tx ? tx.get(ref) : ref.get()))),
    hasPaidOrder ?? customerHasPaidOrder(uid),
    cpfOwners(
      tx ?? null,
      cpfKeys.map(k => k.slice(CPF_KEY_PREFIX.length)),
    ),
  ]);
  const usesOf = (i: number) => (snaps[i].get('usos') as number | undefined) ?? 0;
  const own = usesOf(0);
  const cpfUses = cpfKeys.map((k, j) => (owners.get(k.slice(CPF_KEY_PREFIX.length)) === uid ? 0 : usesOf(j + 1)));
  const uses = Math.max(0, own, ...cpfUses);
  return { uses, hasPaidOrder: paid, ...(uses > own ? { usesFromOtherAccount: true } : {}) };
}

/**
 * "Você já usou este cupom" para quem não pagou: o uso está preso num pedido
 * com o PIX por pagar ou vencido (só é devolvido quando ele é cancelado).
 * Diz onde o cupom está e o que fazer; senão, devolve o motivo como veio.
 */
export async function explainUsedCoupon(code: string, uid: string, reason: string | undefined) {
  if (!reason?.startsWith('Você já usou')) return reason;
  const open = await adminDb
    .collection('orders')
    .where('userId', '==', uid)
    .where('status', 'in', ['pending_payment', 'payment_expired'])
    .limit(10)
    .get()
    .catch(() => null);
  const order = open?.docs.find(d => d.get('couponCode') === code);
  if (!order) return reason;
  return `Este cupom está no seu pedido #${order.id.slice(-8).toUpperCase()}, que ainda não foi pago. Pague ou cancele esse pedido em Meus pedidos para usar o cupom de novo.`;
}

/**
 * Na transação do pedido: soma 1 uso no total, 1 na conta e 1 no CPF.
 * A conta guarda as chaves usadas, para a devolução.
 */
export function consumeCouponUse(tx: Transaction, code: string, uid: string, allKeys: string[] = []): void {
  const keys = allKeys.filter(isCpfKey);
  tx.update(adminDb.collection('coupons').doc(code), { usedCount: FieldValue.increment(1) });
  tx.set(
    couponCustomerRef(code, uid),
    {
      usos: FieldValue.increment(1),
      ...(keys.length ? { chaves: FieldValue.arrayUnion(...keys) } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
  for (const key of keys) {
    tx.set(
      couponCustomerRef(code, key),
      { usos: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
  }
}

/**
 * Devolve 1 uso de cupom (usedCount - 1, e o do cliente) quando um pedido
 * que consumiu o cupom não chega a ser pago: falha no gateway logo após
 * criar o pedido, cancelamento pelo cliente/lojista antes do pagamento ou
 * cancelamento automático por falta de pagamento.
 *
 * Sem isso, cada PIX abandonado "gastava" um uso pra sempre e cupons com
 * maxUses se esgotavam sem nenhuma venda de verdade.
 *
 * Best-effort: nunca lança (o fluxo que chama já concluiu o que importa).
 * Transação pra nunca deixar contagem negativa.
 */
export async function releaseCouponUse(couponCode: string | null | undefined, uid?: string | null): Promise<void> {
  if (!couponCode) return;
  const ref = adminDb.collection('coupons').doc(couponCode);
  const customerRef = uid ? couponCustomerRef(couponCode, uid) : null;
  try {
    await adminDb.runTransaction(async tx => {
      const [snap, customerSnap] = await Promise.all([tx.get(ref), customerRef ? tx.get(customerRef) : null]);
      if (!snap.exists) return;
      // CPF que esta conta somou ao usar o cupom. Uma chave email_ de pedido
      // antigo não é mais lida nem descontada.
      const keys = ((customerSnap?.get('chaves') as unknown[] | undefined) ?? []).filter(isCpfKey);
      const keyRefs = keys.map(k => couponCustomerRef(couponCode, k));
      const keySnaps = await Promise.all(keyRefs.map(r => tx.get(r)));
      if (((snap.data()!.usedCount as number | undefined) ?? 0) > 0) {
        tx.update(ref, { usedCount: FieldValue.increment(-1) });
      }
      if (customerRef && ((customerSnap?.get('usos') as number | undefined) ?? 0) > 0) {
        tx.update(customerRef, { usos: FieldValue.increment(-1), updatedAt: FieldValue.serverTimestamp() });
      }
      keySnaps.forEach((ks, i) => {
        if (((ks.get('usos') as number | undefined) ?? 0) > 0) {
          tx.update(keyRefs[i], { usos: FieldValue.increment(-1), updatedAt: FieldValue.serverTimestamp() });
        }
      });
    });
  } catch (err) {
    console.error('[coupon] falha ao devolver uso do cupom', couponCode, err);
  }
}

/**
 * Conta de convidado virou conta de verdade (merge-guest): os usos de cupom
 * do convidado passam para a conta, senão o limite por cliente recomeçava.
 * Best-effort: nunca lança.
 */
export async function moveCouponUsage(code: string, fromUid: string, toUid: string): Promise<void> {
  const from = couponCustomerRef(code, fromUid);
  const to = couponCustomerRef(code, toUid);
  try {
    await adminDb.runTransaction(async tx => {
      const snap = await tx.get(from);
      const uses = (snap.get('usos') as number | undefined) ?? 0;
      if (!snap.exists) return;
      const chaves = ((snap.get('chaves') as unknown[] | undefined) ?? []).filter(isCpfKey);
      // A chave do CPF já conta esses usos: só a conta muda de dono.
      if (uses > 0) {
        tx.set(
          to,
          {
            usos: FieldValue.increment(uses),
            ...(chaves.length ? { chaves: FieldValue.arrayUnion(...chaves) } : {}),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      }
      tx.delete(from);
    });
  } catch (err) {
    console.error('[coupon] falha ao mover usos do convidado', code, err);
  }
}
