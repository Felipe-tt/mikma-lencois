import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { sendEmail, emailEnabled } from '@/lib/email/send';
import { adminDb } from '@/lib/firebase/admin';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { verifyAuth, safeJson, getClientIp, tooManyRequests } from '@/lib/platform/security';

const bodySchema = z.object({
  // Sem "/": com barra o ID virava caminho e apontava para outro documento.
  conversationId: z
    .string()
    .min(1)
    .max(300)
    .regex(/^[^/]+$/),
  text: z.string().min(1).max(10_000),
  subject: z.string().max(300).optional(),
});

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  if (!(await rateLimit(`email-send:${ip}`, 20, 60_000))) {
    return tooManyRequests(rateLimitRetryAfter(`email-send:${ip}`));
  }

  const auth = await verifyAuth(req, { roles: ['seller', 'admin'] });
  if (!auth.ok) return auth.response;

  if (!emailEnabled()) {
    // O nome da variável fica só no log: no painel a vendedora via
    // "RESEND_API_KEY ausente" e não sabia o que fazer.
    console.error('[email/send] envio desligado: RESEND_API_KEY ausente');
    return NextResponse.json(
      { error: 'O envio de e-mail não está ligado. Avise quem cuida do site.', code: 'email_off' },
      { status: 503 },
    );
  }

  const parsedBody = await safeJson(req, 16_384);
  if (!parsedBody.ok) return parsedBody.response;

  const result = bodySchema.safeParse(parsedBody.data);
  if (!result.success) {
    return NextResponse.json({ error: 'Dados inválidos', details: result.error.flatten() }, { status: 400 });
  }
  const { conversationId, text, subject } = result.data;

  const convRef = adminDb.collection('conversations').doc(conversationId);
  const convSnap = await convRef.get();
  if (!convSnap.exists) {
    return NextResponse.json(
      { error: 'Esta conversa não existe mais. Volte para a lista de mensagens.' },
      { status: 404 },
    );
  }
  const conv = convSnap.data() as { customerEmail: string };

  const finalSubject = subject || `Re: contato Mikma Lençóis`;
  const now = new Date().toISOString();

  try {
    await sendEmail({
      to: conv.customerEmail,
      from: 'contato',
      subject: finalSubject,
      text,
      replyTo: process.env.EMAIL_CONTATO_ADDRESS || 'contato@mikma.com.br',
    });
  } catch (err) {
    console.error('Erro ao enviar e-mail:', err);
    return NextResponse.json({ error: 'O e-mail não saiu. Tente de novo em alguns minutos.' }, { status: 502 });
  }

  await convRef.collection('messages').add({
    direction: 'outbound',
    from: process.env.EMAIL_CONTATO_ADDRESS || 'contato@mikma.com.br',
    to: conv.customerEmail,
    subject: finalSubject,
    text,
    createdAt: now,
    sentBy: auth.decoded.uid,
  });

  await convRef.set(
    {
      lastMessagePreview: text.slice(0, 140),
      lastMessageAt: now,
      unread: false,
      messageCount: FieldValue.increment(1),
    },
    { merge: true },
  );

  return NextResponse.json({ ok: true });
}
