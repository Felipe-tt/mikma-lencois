import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { COLLECTIONS, SUBCOLLECTIONS } from '@/lib/platform/collections';

/** Conversa da caixa de e-mail do painel: conversations/{id}. */
export const conversationDoc = (id: string) => adminDb.collection(COLLECTIONS.conversations).doc(id);

/** Mensagem de uma conversa: conversations/{id}/messages/{messageId}. */
export const conversationMessageDoc = (id: string, messageId: string) =>
  conversationDoc(id).collection(SUBCOLLECTIONS.messages).doc(messageId);

/**
 * Grava o e-mail recebido na conversa (cria a conversa se for a primeira).
 * Devolve se a conversa passou de lida para não lida (false se a mensagem
 * já tinha sido gravada por um reenvio que chegou junto).
 */
export async function saveInboundMessage(params: {
  conversationId: string;
  messageId: string;
  customerEmail: string;
  headerName: string | undefined;
  senderVerified: boolean;
  preview: string;
  now: string;
  message: Record<string, unknown>;
}): Promise<boolean> {
  const { customerEmail, headerName, preview, now } = params;
  const convRef = conversationDoc(params.conversationId);
  const msgRef = conversationMessageDoc(params.conversationId, params.messageId);
  let becameUnread = false;
  await adminDb.runTransaction(async tx => {
    const [snap, msgSnap] = await Promise.all([tx.get(convRef), tx.get(msgRef)]);
    if (msgSnap.exists) return; // gravado por um reenvio que chegou junto
    becameUnread = snap.data()?.unread !== true;
    const customerName = params.senderVerified || !snap.data()?.customerName ? headerName : undefined;
    tx.set(
      convRef,
      {
        customerEmail,
        ...(customerName ? { customerName } : {}),
        lastMessagePreview: preview,
        lastMessageAt: now,
        unread: true,
        messageCount: FieldValue.increment(1),
        ...(snap.exists ? {} : { createdAt: now }),
      },
      { merge: true },
    );

    tx.set(msgRef, params.message);
  });
  return becameUnread;
}

/**
 * Resposta da equipe: a mensagem e o resumo da conversa (lida). `sendId`
 * repetido (a resposta do envio se perdeu) não grava a mensagem de novo.
 */
export async function saveOutboundMessage(
  conversationId: string,
  message: Record<string, unknown> & { text: string; createdAt: string },
  sendId?: string,
) {
  const convRef = conversationDoc(conversationId);
  const messages = convRef.collection(SUBCOLLECTIONS.messages);
  const msgRef = sendId ? messages.doc(sendId) : messages.doc();
  await adminDb.runTransaction(async tx => {
    if ((await tx.get(msgRef)).exists) return;
    tx.set(msgRef, message);
    tx.set(
      convRef,
      {
        lastMessagePreview: message.text.slice(0, 140),
        lastMessageAt: message.createdAt,
        unread: false,
        messageCount: FieldValue.increment(1),
      },
      { merge: true },
    );
  });
}
