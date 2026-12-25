import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { saveInboundAttachments } from '@/lib/email/inboundAttachments';
import { getResend } from '@/lib/email/send';
import { adminDb } from '@/lib/firebase/admin';
import { readJson } from '@/lib/platform/body';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireStaff, tooManyRequests } from '@/lib/platform/security';

interface Params {
  params: Promise<{ id: string }>;
}

const bodySchema = z.object({ messageId: z.string().regex(/^[\w-]{1,100}$/) });

/**
 * POST /api/painel/conversations/[id]/anexos {messageId}: busca de novo no
 * Resend os anexos de um e-mail recebido que chegou sem eles (até dez/2026
 * a lista vinha do endpoint errado e nenhum anexo era guardado).
 */
export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params;
  if (!isDocId(id)) return invalidDocId();
  const staff = await requireStaff(req);
  if (staff instanceof NextResponse) return staff;

  const key = `email-anexos:${staff.uid}`;
  if (!(await rateLimit(key, 30, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(key), 'Muitas tentativas.');
  }

  // Corpo com teto: req.json() lia qualquer tamanho antes de validar.
  const parsed = bodySchema.safeParse(await readJson(req, 1024).catch(() => null));
  if (!parsed.success || !/^[\w.@+-]{1,200}$/.test(id)) {
    return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 });
  }

  const msgRef = adminDb.collection('conversations').doc(id).collection('messages').doc(parsed.data.messageId);
  const snap = await msgRef.get();
  const msg = snap.data();
  if (!snap.exists || msg?.direction !== 'inbound') {
    return NextResponse.json({ error: 'Mensagem não encontrada' }, { status: 404 });
  }
  if (Array.isArray(msg.attachments) && msg.attachments.length > 0) {
    return NextResponse.json({ count: msg.attachments.length });
  }

  const resend = getResend();
  const { data: email } = await resend.emails.receiving.get(parsed.data.messageId);
  if (!email) {
    return NextResponse.json(
      { error: 'Os anexos deste e-mail não estão mais guardados no serviço de e-mail.' },
      { status: 404 },
    );
  }
  const { ok, attachments } = await saveInboundAttachments(resend, parsed.data.messageId, email.html ?? '');
  if (!ok) {
    return NextResponse.json({ error: 'Não deu para buscar os anexos agora. Tente de novo.' }, { status: 502 });
  }
  if (attachments.length > 0) await msgRef.update({ attachments });
  return NextResponse.json({ count: attachments.length });
}
