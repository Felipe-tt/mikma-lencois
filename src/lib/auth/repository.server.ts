import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { cpfOwnerRef, ownerFromSnap } from '@/lib/orders/cpfOwner';
import { NO_RELEASE, prepareReservationRelease } from '@/lib/orders/releaseReservation';
import { COLLECTIONS, SUBCOLLECTIONS } from '@/lib/platform/collections';
import { piiPatch, readPii } from '@/lib/platform/piiCrypto';
import { onlyDigits } from '@/lib/shared/masks';

/** Perfil do cliente em users/{uid}. */
const userDoc = (uid: string) => adminDb.collection(COLLECTIONS.users).doc(uid);

export const getUserSnap = (uid: string) => userDoc(uid).get();

export async function deleteUserProfile(uid: string) {
  await userDoc(uid).delete();
}

/** Algum pedido da conta (só para saber se existe). */
export const findAnyOrderOf = (uid: string) =>
  adminDb.collection(COLLECTIONS.orders).where('userId', '==', uid).limit(1).get();

/** Pedidos, trocas e avaliações do convidado (até 50 de cada). */
export function listGuestOwned(guestUid: string) {
  return Promise.all([
    adminDb.collection(COLLECTIONS.orders).where('userId', '==', guestUid).limit(50).get(),
    adminDb.collection(COLLECTIONS.returns).where('userId', '==', guestUid).limit(50).get(),
    adminDb.collection(COLLECTIONS.reviews).where('userId', '==', guestUid).limit(50).get(),
  ]);
}

/**
 * Passa pedidos, trocas e avaliações do convidado para a conta e apaga o
 * perfil do convidado, num batch só. O CPF do convidado vai em HMAC para os
 * pedidos (campo `cpfField`).
 */
export async function moveGuestToAccount(params: {
  guestUid: string;
  accountUid: string;
  orders: FirebaseFirestore.QuerySnapshot;
  returns: FirebaseFirestore.QuerySnapshot;
  reviews: FirebaseFirestore.QuerySnapshot;
  cpfField: string;
  guestCpfHash: string | null;
}) {
  const { guestUid, accountUid, orders, returns, reviews, cpfField, guestCpfHash } = params;
  const batch = adminDb.batch();
  orders.docs.forEach(d =>
    batch.update(d.ref, {
      userId: accountUid,
      mergedFromGuest: guestUid,
      ...(guestCpfHash ? { [cpfField]: guestCpfHash } : {}),
    }),
  );
  returns.docs.forEach(d => batch.update(d.ref, { userId: accountUid }));
  reviews.docs.forEach(d => batch.update(d.ref, { userId: accountUid }));
  batch.delete(userDoc(guestUid));
  await batch.commit();
}

/**
 * Grava o CPF na conta só se ela ainda não tem: relê a conta numa transação
 * para não sobrescrever um CPF gravado nesse meio tempo.
 */
export async function setCpfIfEmpty(uid: string, cpf: string) {
  const ref = userDoc(uid);
  await adminDb.runTransaction(async tx => {
    const current = onlyDigits(readPii((await tx.get(ref)).data()).cpf);
    if (current) return;
    tx.set(ref, piiPatch({ cpf }), { merge: true });
  });
}

// ---------------------------------------------------------------------------
// convidado ("comprar sem cadastro")

/** Grava e-mail e aceite dos termos do convidado (createdAt só no primeiro). */
export async function saveGuestProfile(uid: string, data: Record<string, unknown>) {
  const ref = userDoc(uid);
  const snap = await ref.get();
  await ref.set(
    {
      ...data,
      ...(snap.exists ? {} : { createdAt: new Date().toISOString() }),
    },
    { merge: true },
  );
}

// ---------------------------------------------------------------------------
// cadastro, confirmação de e-mail e senha

/** Conta nova: users/{uid} criado do zero. */
export async function createUserProfile(uid: string, data: Record<string, unknown>) {
  await userDoc(uid).set(data);
}

export async function updateUserProfile(uid: string, data: Record<string, unknown>) {
  await userDoc(uid).update(data);
}

const emailVerificationDoc = (email: string) => adminDb.collection(COLLECTIONS.emailVerifications).doc(email);

export const getEmailVerificationSnap = (email: string) => emailVerificationDoc(email).get();

export async function saveEmailVerification(email: string, data: Record<string, unknown>) {
  await emailVerificationDoc(email).set(data);
}

export async function updateEmailVerification(email: string, data: Record<string, unknown>) {
  await emailVerificationDoc(email).update(data);
}

export async function deleteEmailVerification(email: string) {
  await emailVerificationDoc(email).delete();
}

const passwordResetDoc = (email: string) => adminDb.collection(COLLECTIONS.passwordResets).doc(email);

export const getPasswordResetSnap = (email: string) => passwordResetDoc(email).get();

export async function savePasswordReset(email: string, data: Record<string, unknown>) {
  await passwordResetDoc(email).set(data);
}

export async function updatePasswordReset(email: string, data: Record<string, unknown>) {
  await passwordResetDoc(email).update(data);
}

export async function deletePasswordReset(email: string) {
  await passwordResetDoc(email).delete();
}

// ---------------------------------------------------------------------------
// confirmação de login por e-mail

const loginChallengeDoc = (email: string) => adminDb.collection(COLLECTIONS.loginChallenges).doc(email);

export const getLoginChallengeSnap = (email: string) => loginChallengeDoc(email).get();

export async function saveLoginChallenge(email: string, data: Record<string, unknown>) {
  await loginChallengeDoc(email).set(data);
}

/** Ticket de login ainda não usado (id = hash do desafio). */
export async function deleteLoginTicket(challengeHash: string) {
  await adminDb.collection(COLLECTIONS.loginTickets).doc(challengeHash).delete();
}

// ---------------------------------------------------------------------------
// dados da conta (LGPD: CPF e telefone, exportar, excluir)

export async function mergeUserProfile(uid: string, data: Record<string, unknown>) {
  await userDoc(uid).set(data, { merge: true });
}

/**
 * Tudo o que o banco guarda da conta, para a exportação. O que é guardado
 * pelo e-mail (avise-me, atendimento) só com `email` (confirmado).
 */
export function readAccountData(uid: string, email: string | undefined, conversationId: string | null) {
  return Promise.all([
    userDoc(uid).get(),
    adminDb.collection(COLLECTIONS.orders).where('userId', '==', uid).get(),
    adminDb.collection(COLLECTIONS.carts).doc(uid).get(),
    adminDb.collection(COLLECTIONS.wishlists).doc(uid).get(),
    adminDb.collection(COLLECTIONS.reviews).where('userId', '==', uid).get(),
    adminDb.collection(COLLECTIONS.returns).where('userId', '==', uid).get(),
    email ? adminDb.collection(COLLECTIONS.restockRequests).where('email', '==', email).get() : null,
    conversationId
      ? adminDb
          .collection(COLLECTIONS.conversations)
          .doc(conversationId)
          .collection(SUBCOLLECTIONS.messages)
          .limit(500)
          .get()
      : null,
    adminDb.collection(COLLECTIONS.passkeys).where('uid', '==', uid).get(),
  ]);
}

export const getUserDevicesSnap = (uid: string) => adminDb.collection(COLLECTIONS.userDevices).doc(uid).get();

/** Pedidos não pagos da conta (pendentes e com PIX vencido). */
export const listUnpaidOrdersOf = (uid: string) =>
  adminDb
    .collection(COLLECTIONS.orders)
    .where('userId', '==', uid)
    .where('status', 'in', ['pending_payment', 'payment_expired'])
    .get();

/**
 * Cancela o pedido não pago da conta que vai ser excluída, relendo o status
 * na transação (o webhook pode confirmar o pagamento no meio). Devolve os
 * dados do pedido cancelado, ou null se ele mudou.
 */
export function cancelOrderForAccountDeletion(orderRef: FirebaseFirestore.DocumentReference) {
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(orderRef);
    const data = snap.data();
    if (!data || (data.status !== 'pending_payment' && data.status !== 'payment_expired')) return null;
    // Só pending_payment ainda tem reserva (a do PIX vencido já foi liberada).
    const release = data.status === 'pending_payment' ? await prepareReservationRelease(tx, data.items) : NO_RELEASE;
    const now = new Date().toISOString();
    tx.update(orderRef, {
      status: 'cancelled',
      cancelledAt: now,
      updatedAt: FieldValue.serverTimestamp(),
      timeline: FieldValue.arrayUnion({ status: 'cancelled', at: now, note: 'Conta excluída pelo cliente' }),
    });
    release();
    return data;
  });
}

/**
 * Monta o lote que apaga os documentos da conta: perfil, carrinho (e o link
 * "Montar junto" dele, se for desta conta), lista de desejos, dono do CPF,
 * tokens de notificação e avisos do sino. Quem chama faz o commit.
 */
export async function prepareAccountDocsDeletion(uid: string): Promise<{ commit(): Promise<unknown> }> {
  const batch = adminDb.batch();
  batch.delete(userDoc(uid));
  batch.delete(adminDb.collection(COLLECTIONS.team).doc(uid));
  // Link do "Montar junto", se ligado: apontava para a conta apagada.
  const shareToken = (await adminDb.collection(COLLECTIONS.carts).doc(uid).get()).data()?.share?.token as
    string | undefined;
  // Só se o link for mesmo desta conta: carts/{uid} é gravado pelo próprio
  // cliente, e o token ali podia ser o do link de outra pessoa.
  if (
    typeof shareToken === 'string' &&
    shareToken &&
    !shareToken.includes('/') &&
    (await adminDb.collection(COLLECTIONS.sharedCarts).doc(shareToken).get()).data()?.uid === uid
  ) {
    batch.delete(adminDb.collection(COLLECTIONS.sharedCarts).doc(shareToken));
  }
  batch.delete(adminDb.collection(COLLECTIONS.carts).doc(uid));
  batch.delete(adminDb.collection(COLLECTIONS.wishlists).doc(uid));
  // Dono do CPF (lib/orders/cpfOwner.ts): sem a conta, o CPF fica livre
  // para a mesma pessoa criar outra.
  const cpfHash = (await userDoc(uid).get()).get('cpfHash');
  if (typeof cpfHash === 'string' && cpfHash && ownerFromSnap(await cpfOwnerRef(cpfHash).get()) === uid) {
    batch.delete(cpfOwnerRef(cpfHash));
  }
  // Tokens de notificação do painel (conta de equipe).
  const pushSnap = await adminDb.collection(COLLECTIONS.pushTokens).where('uid', '==', uid).get();
  for (const d of pushSnap.docs) batch.delete(d.ref);

  const notifSnap = await adminDb.collection(`${COLLECTIONS.notifications}/${uid}/${SUBCOLLECTIONS.items}`).get();
  for (const d of notifSnap.docs) batch.delete(d.ref);
  return batch;
}

/** Pedidos de "avise-me quando chegar" com esse e-mail (até 400). */
export async function deleteRestockRequestsOf(email: string) {
  const reqSnap = await adminDb.collection(COLLECTIONS.restockRequests).where('email', '==', email).limit(400).get();
  if (!reqSnap.empty) {
    const b2 = adminDb.batch();
    reqSnap.docs.forEach(d => b2.delete(d.ref));
    await b2.commit();
  }
}
