import type { DocumentSnapshot, Transaction } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { hasEverPaidOrder } from '@/lib/orders/cpfLock';
import { cpfBlindIndex } from '@/lib/platform/piiCrypto';
import { onlyDigits } from '@/lib/shared/masks';

/**
 * Dono do CPF: cpfDono/{cpfHash} { uid }. A primeira conta que paga um
 * pedido com o CPF fica sendo a dona dele (gravado na transação que marca
 * o pedido como pago, ver confirmPayment.ts). Sem isso, quem sabia o CPF de
 * outra pessoa gravava esse CPF no próprio perfil (só o dígito é
 * conferido) e, com pedidos não pagos ou cupom usado, travava a dona do
 * CPF no teto de peças e no limite do cupom por CPF.
 *
 * Só o servidor lê e grava (firestore.rules nega tudo pelo client SDK): o
 * id é o HMAC do CPF, e saber se ele existe já diria que o CPF comprou aqui.
 */
const CPF_DONO = 'cpfDono';

export const CPF_EM_OUTRA_CONTA = 'Este CPF já está em outra conta. Se for seu, fale com a loja pelo WhatsApp.';
export const CPF_EM_OUTRA_CONTA_CODE = 'CPF_EM_OUTRA_CONTA';

const PAID_STATUSES = ['paid', 'preparing', 'shipped', 'delivered'];

export const cpfDonoRef = (cpfHash: string) => adminDb.collection(CPF_DONO).doc(cpfHash);

/** Uid da dona do CPF lido no índice, ou null. */
export function donaDoSnap(
  snap: DocumentSnapshot | { exists: boolean; get: (f: string) => unknown } | null | undefined,
): string | null {
  if (!snap?.exists) return null;
  const uid = snap.get('uid');
  return typeof uid === 'string' && uid ? uid : null;
}

/**
 * Na transação do pedido pago: grava a dona do CPF se ainda não tem.
 * `snap` é a leitura de cpfDonoRef(cpfHash) feita antes das escritas.
 */
export function gravarDonaNaTx(tx: Transaction, cpfHash: string, uid: string, snap: DocumentSnapshot): void {
  if (snap.exists) return;
  tx.set(cpfDonoRef(cpfHash), { uid, at: new Date().toISOString() });
}

/** Grava a dona achada pelo caminho antigo. Não sobrescreve quem já está lá. */
async function gravarDona(cpfHash: string, uid: string): Promise<void> {
  try {
    await cpfDonoRef(cpfHash).create({ uid, at: new Date().toISOString() });
  } catch (err) {
    // ALREADY_EXISTS: outra gravação chegou antes, vale a dela.
    if ((err as { code?: unknown }).code !== 6) console.error('[cpfDono] falha ao gravar o índice', err);
  }
}

/**
 * Uid da dona do CPF. Primeiro o índice; sem ele, procura uma vez pelo
 * caminho antigo (compras pagas antes do índice existir) e grava o que
 * achar, para a próxima vez ser só a leitura do índice. A busca antiga lê
 * poucas contas (as com o mesmo cpfHash no perfil) e só roda quando o CPF
 * vai ser gravado num perfil.
 */
export async function donaDoCpf(cpfHash: string, uidAtual: string): Promise<string | null> {
  const indexed = donaDoSnap(await cpfDonoRef(cpfHash).get());
  if (indexed) return indexed;
  const [paidOrder, profiles] = await Promise.all([
    // Convidado juntado a uma conta: o CPF fica no pedido (couponUsage.ts).
    adminDb.collection('orders').where('cpfHash', '==', cpfHash).where('status', 'in', PAID_STATUSES).limit(1).get(),
    adminDb.collection('users').where('cpfHash', '==', cpfHash).limit(10).get(),
  ]);
  const fromOrder = paidOrder.docs[0]?.get('userId');
  let dona: string | null = typeof fromOrder === 'string' && fromOrder ? fromOrder : null;
  // Conta excluída (o pedido fica, sem o perfil): não segura o CPF.
  if (dona && !(await adminDb.collection('users').doc(dona).get()).exists) dona = null;
  if (!dona) {
    for (const d of profiles.docs) {
      if (d.id === uidAtual) continue;
      if (await hasEverPaidOrder(d.id)) {
        dona = d.id;
        break;
      }
    }
  }
  if (dona) await gravarDona(cpfHash, dona);
  return dona;
}

/**
 * O CPF (só dígitos) já é de outra conta com compra paga? Sem a chave de
 * PII não há cpfHash para comparar: deixa passar, como antes.
 */
export async function cpfDeOutraConta(cpf: string, uid: string): Promise<boolean> {
  const digits = onlyDigits(cpf);
  if (digits.length !== 11 || !process.env.PII_ENCRYPTION_KEY) return false;
  const dona = await donaDoCpf(cpfBlindIndex(digits), uid);
  return !!dona && dona !== uid;
}

/** Donas dos CPFs (cpfHash -> uid), lidas na transação quando `tx` vem. */
export async function donasDosCpfs(tx: Transaction | null, hashes: string[]): Promise<Map<string, string>> {
  const snaps = await Promise.all(hashes.map(h => (tx ? tx.get(cpfDonoRef(h)) : cpfDonoRef(h).get())));
  const out = new Map<string, string>();
  snaps.forEach((s, i) => {
    const dona = donaDoSnap(s);
    if (dona) out.set(hashes[i], dona);
  });
  return out;
}

/**
 * Convidado juntado a uma conta (merge-guest): se o convidado era o dono do
 * CPF, a conta passa a ser (os pedidos pagos foram para ela). Best-effort.
 */
export async function moverDonaDoCpf(cpfHash: string, fromUid: string, toUid: string): Promise<void> {
  const ref = cpfDonoRef(cpfHash);
  try {
    await adminDb.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (donaDoSnap(snap) === fromUid) tx.set(ref, { uid: toUid, at: new Date().toISOString() });
    });
  } catch (err) {
    console.error('[cpfDono] falha ao passar o CPF do convidado para a conta', err);
  }
}
