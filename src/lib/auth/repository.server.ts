import 'server-only';

import { adminDb } from '@/lib/firebase/admin';
import { COLLECTIONS } from '@/lib/platform/collections';
import { piiPatch, readPii } from '@/lib/platform/piiCrypto';

/** Perfil do cliente em users/{uid}. */
export const userDoc = (uid: string) => adminDb.collection(COLLECTIONS.users).doc(uid);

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
    const current = readPii((await tx.get(ref)).data()).cpf.replace(/\D/g, '');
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
