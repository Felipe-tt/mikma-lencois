import 'server-only';

import { adminDb } from '@/lib/firebase/admin';
import { COLLECTIONS } from '@/lib/platform/collections';

/** Configurações da loja: settings/store. */
export const storeSettingsDoc = () => adminDb.collection(COLLECTIONS.settings).doc('store');

export const getStoreSettingsSnap = () => storeSettingsDoc().get();

/** Grava campos em settings/store (merge). */
export async function mergeStoreSettings(data: Record<string, unknown>) {
  await storeSettingsDoc().set(data, { merge: true });
}
