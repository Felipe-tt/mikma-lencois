import 'server-only';

import { adminDb } from '@/lib/firebase/admin';
import { COLLECTIONS, SUBCOLLECTIONS } from '@/lib/platform/collections';

/** Conversa da caixa de e-mail do painel: conversations/{id}. */
export const conversationDoc = (id: string) => adminDb.collection(COLLECTIONS.conversations).doc(id);

/** Mensagem de uma conversa: conversations/{id}/messages/{messageId}. */
export const conversationMessageDoc = (id: string, messageId: string) =>
  conversationDoc(id).collection(SUBCOLLECTIONS.messages).doc(messageId);
