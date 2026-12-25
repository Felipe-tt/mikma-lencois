import 'server-only';

import { adminDb } from '@/lib/firebase/admin';
import { COLLECTIONS } from '@/lib/platform/collections';

/** Perfil do cliente em users/{uid}. */
export const userDoc = (uid: string) => adminDb.collection(COLLECTIONS.users).doc(uid);

export const getUserSnap = (uid: string) => userDoc(uid).get();
