import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { deleteConversation } from '@/lib/email/deleteConversation';
import { conversationDoc } from '@/lib/email/repository.server';
import { adminDb } from '@/lib/firebase/admin';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireStaff, tooManyRequests } from '@/lib/platform/security';
import { storageFiles } from '@/lib/platform/storageFiles';

interface Params {
  params: Promise<{ id: string }>;
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const { id } = await params;
  if (!isDocId(id)) return invalidDocId();

  const staff = await requireStaff(req);
  if (staff instanceof NextResponse) return staff;

  // Rate limit: 30 exclusões por hora por usuário
  const key = `delete-conversation:${staff.uid}`;
  if (!(await rateLimit(key, 30, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(key), 'Muitas tentativas.');
  }

  const convRef = conversationDoc(id);
  const convSnap = await convRef.get();
  if (!convSnap.exists) {
    return NextResponse.json({ error: 'Conversa não encontrada' }, { status: 404 });
  }

  // Mensagens e anexos do cliente no Storage (antes os anexos ficavam).
  const deletedMessages = await deleteConversation(adminDb, storageFiles(), convRef);

  return NextResponse.json({ deleted: true, deletedMessages });
}
