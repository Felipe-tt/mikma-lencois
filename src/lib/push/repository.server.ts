import 'server-only';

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
