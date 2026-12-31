import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { COLLECTIONS, SUBCOLLECTIONS } from '@/lib/platform/collections';

/** Avisos do sino do painel: notifications/seller/items. */
export const sellerNotifications = () =>
  adminDb.collection(COLLECTIONS.notifications).doc('seller').collection(SUBCOLLECTIONS.items);

/** Grava um aviso no sino do painel (o chamador decide se a falha importa). */
export async function addSellerNotification(data: Record<string, unknown>) {
  await sellerNotifications().add(data);
}

/** Mesmo aviso, gravado por doc().set() num id novo. */
export async function setNewSellerNotification(data: Record<string, unknown>) {
  await sellerNotifications().doc().set(data);
}

// ---------------------------------------------------------------------------
// tokens de push da equipe

const pushTokenDoc = (token: string) => adminDb.collection(COLLECTIONS.pushTokens).doc(token);

/**
 * Grava o token (um documento por token). Token que já é de outra pessoa
 * da equipe só muda de dono no mesmo aparelho. Devolve true quando o token
 * é de outra conta e nada foi gravado.
 */
export function claimPushToken(params: { token: string; uid: string; role: string; device: string | null }) {
  const { token, uid, role, device } = params;
  const ref = pushTokenDoc(token);
  return adminDb.runTransaction(async tx => {
    const cur = (await tx.get(ref)).data();
    if (cur && cur.uid !== uid && !(device && cur.device === device)) return true;
    tx.set(
      ref,
      {
        uid,
        role,
        token,
        ...(device ? { device } : {}),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    return false;
  });
}

/** Tokens de uma pessoa da equipe. */
export const listPushTokensOf = (uid: string) =>
  adminDb.collection(COLLECTIONS.pushTokens).where('uid', '==', uid).get();

export async function deletePushTokens(ids: string[]) {
  const batch = adminDb.batch();
  for (const id of ids) batch.delete(pushTokenDoc(id));
  await batch.commit();
}

/** O token está cadastrado para esta pessoa. */
export async function ownsPushToken(token: string, uid: string): Promise<boolean> {
  return (await pushTokenDoc(token).get()).data()?.uid === uid;
}

/** Apaga o token só se for da própria pessoa. */
export async function deleteOwnPushToken(token: string, uid: string) {
  const doc = await pushTokenDoc(token).get();
  if (doc.exists && doc.data()?.uid === uid) {
    await doc.ref.delete();
  }
}
