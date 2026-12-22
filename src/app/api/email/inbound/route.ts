import { NextRequest, NextResponse } from 'next/server';
import { conversationIdFor } from '@/lib/email/conversationId';
import { emailFromHeader, nameFromHeader } from '@/lib/email/address';
import { stripQuotedHtml } from '@/lib/email/stripQuoted';
import { Webhook } from 'svix';
import { getResend } from '@/lib/email';
import { adminDb } from '@/lib/firebase/admin';
import { saveInboundAttachments } from '@/lib/email/inboundAttachments';
import { sanitizeInboundHtml } from '@/lib/email/sanitize';
import { FieldValue } from 'firebase-admin/firestore';
import { rateLimit, rateLimitRetryAfter } from '@/lib/rateLimit';
import { getClientIp, tooManyRequests } from '@/lib/security';
import { resendEventSchema } from './schema';
import { readBodyText } from '@/lib/body';
import { notifySeller } from '@/lib/push/notifySeller';
import { createHash } from 'node:crypto';
import { senderAuthFrom } from '@/lib/email/senderAuth';

interface ResendInboundEvent {
  type: string;
  created_at: string;
  data: { email_id: string; from: string; to: string[]; subject?: string };
}


const REPORT_ADDRESS = 'relatorios@mikma.com.br';

/**
 * Teto de e-mails gravados por remetente. O limite por IP de cima não segura
 * spam: quem chama é sempre o Resend. Sem este, um remetente em laço enchia a
 * conversa e o Storage (anexos) sem fim. Passou do teto, o e-mail é ignorado
 * com 200 (um erro faria o Resend repetir).
 */
const SENDER_MAX_PER_HOUR = 20;
const SUBJECT_MAX = 300;
const NAME_MAX = 200;
function isReportAddress(raw: string): boolean {
  return emailFromHeader(raw) === REPORT_ADDRESS;
}


export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  if (!await rateLimit(`email-inbound:${ip}`, 30, 60_000)) {
    return tooManyRequests(rateLimitRetryAfter(`email-inbound:${ip}`));
  }

  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) {
    console.error('RESEND_WEBHOOK_SECRET não configurada');
    return NextResponse.json({ error: 'Webhook não configurado' }, { status: 500 });
  }

  // Assinatura exige body BRUTO, não pode usar req.json() antes disso. O
  // webhook só traz os metadados (o conteúdo é buscado depois): 256 KB sobra.
  let rawBody: string;
  try {
    rawBody = await readBodyText(req, 262_144);
  } catch {
    return NextResponse.json({ error: 'Payload muito grande' }, { status: 413 });
  }
  const svixHeaders = {
    'svix-id': req.headers.get('svix-id') ?? '',
    'svix-timestamp': req.headers.get('svix-timestamp') ?? '',
    'svix-signature': req.headers.get('svix-signature') ?? '',
  };

  let event: ResendInboundEvent;
  try {
    // verify lança se a assinatura não bate. No svix 2 ele não devolve mais
    // o corpo, então o evento é lido do texto original já conferido.
    new Webhook(secret).verify(rawBody, svixHeaders);
    event = resendEventSchema.parse(JSON.parse(rawBody)) as ResendInboundEvent;
  } catch {
    return NextResponse.json({ error: 'Assinatura ou payload inválido' }, { status: 400 });
  }

  if (event.type !== 'email.received') {
    return NextResponse.json({ ok: true });
  }

  const { from, email_id } = event.data;
  if (!from || !email_id) {
    return NextResponse.json({ error: 'Payload incompleto' }, { status: 400 });
  }

  // Relatórios automáticos de TLS (TLS-RPT, ver dominio-seguranca.yml):
  // não são conversa com cliente, então nem buscam o conteúdo nem gravam.
  if (event.data.to.length > 0 && event.data.to.every(isReportAddress)) {
    return NextResponse.json({ ok: true, ignored: 'report' });
  }

  // Reenvio do mesmo evento (o Resend repete quando a resposta demora ou
  // falha): a mensagem já foi gravada. Sem esta checagem o contador da
  // conversa subia de novo e os anexos eram baixados e salvos outra vez.
  const customerEmail = emailFromHeader(from);
  const convRef = adminDb.collection('conversations').doc(conversationIdFor(customerEmail));
  const msgRef = convRef.collection('messages').doc(email_id);
  if ((await msgRef.get()).exists) {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  // Chave com hash: o endereço do cliente não vai para o Redis.
  const senderKey = `email-inbound-from:${createHash('sha256').update(customerEmail).digest('hex').slice(0, 32)}`;
  if (!await rateLimit(senderKey, SENDER_MAX_PER_HOUR, 60 * 60_000)) {
    return NextResponse.json({ ok: true, ignored: 'rate' });
  }

  // ── 1. Busca conteúdo completo (webhook só traz metadados) ─────────────────
  // html_format=data_uri (padrão): imagens inline já vêm como base64 no HTML
  // Não precisa substituir CIDs, Resend já faz isso por nós
  const resend = getResend();
  const { data: fullEmail, error: fetchErr } = await resend.emails.receiving.get(email_id);
  if (fetchErr || !fullEmail) {
    console.error('Erro ao buscar e-mail completo:', fetchErr);
    return NextResponse.json({ error: 'Erro ao buscar conteúdo do e-mail' }, { status: 500 });
  }

  const rawText: string = fullEmail.text ?? '';
  const rawHtml: string = fullEmail.html ?? '';
  const subject: string = (fullEmail.subject ?? event.data.subject ?? '').slice(0, SUBJECT_MAX) || '(sem assunto)';

  // ── Remove o histórico citado (quoted reply) ────────────────────────────────
  // Clientes de email incluem o thread completo na resposta. Isolamos só a
  // parte nova antes do quote para exibir algo limpo no painel.

  /**
   * Text: remove tudo a partir de linhas com padrões típicos de quote/header:
   *   "Em [data], [nome] escreveu:"  (Gmail pt-BR)
   *   "On [date], [name] wrote:"     (Gmail en)
   *   "De: " / "From: "             (Outlook forward header)
   *   Linhas que começam com ">"    (quote puro)
   */
  function stripQuotedText(t: string): string {
    const lines = t.split('\n');
    const cutPatterns = [
      /^>+\s?/,                                             // > quoted line
      /^-{3,}\s*(original message|mensagem original)/i,    // --- Original Message ---
      /^On .+wrote:$/i,                                     // On date, X wrote:
      /^Em .+escreveu:$/i,                                  // Em data, X escreveu:
      /^De:\s+/i,                                           // De: (Outlook header)
      /^From:\s+/i,                                         // From:
      /^Enviado:\s+/i,                                      // Enviado: (Outlook)
      /^Sent:\s+/i,                                         // Sent:
    ];
    // Encontra a primeira linha que é claramente um delimitador de quote
    let cutAt = lines.length;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (cutPatterns.some(p => p.test(line))) {
        cutAt = i;
        break;
      }
    }
    return lines.slice(0, cutAt).join('\n').trim();
  }

  // HTML: o histórico citado sai em lib/email/stripQuoted.ts (sem regex no corpo).
  // Teto de tamanho: o documento do Firestore aceita até 1 MB, e uma imagem
  // colada no corpo (data:) passava disso; a gravação falhava e a mensagem
  // se perdia. Grande demais, fica só o texto.
  const text: string = stripQuotedText(rawText).slice(0, 100_000);
  const strippedHtml = rawHtml ? stripQuotedHtml(rawHtml) : '';
  const sanitized = strippedHtml ? sanitizeInboundHtml(strippedHtml) : '';
  const html = sanitized.length <= 600_000 ? sanitized : '';

  // ── 2. Anexos, guardados no Storage (as URLs do Resend expiram) ─────────
  const { attachments: savedAttachments } = await saveInboundAttachments(resend, email_id, rawHtml, { cotaDiaria: true });

  // From é texto livre: sem SPF/DKIM/DMARC, qualquer um escrevia na conversa
  // do cliente como se fosse ele. A mensagem fica marcada (o painel avisa) e
  // o nome de exibição de quem não se autenticou não troca o da conversa
  // (sem resultado, só preenche quando ainda não há nome; falha, nunca).
  const senderAuth = senderAuthFrom(fullEmail.headers, customerEmail);

  // ── 4. Salva no Firestore ──────────────────────────────────────────────────
  const headerName = senderAuth === 'fail' ? undefined : nameFromHeader(from)?.slice(0, NAME_MAX);
  const now = new Date().toISOString();
  // Preview usa o texto limpo (sem quote), se vazio (só citação), usa assunto
  const preview = text.trim().slice(0, 140) || subject;

  // A equipe só via a mensagem se abrisse o painel: não havia push nem
  // aviso no sino. Avisa quando a conversa passa de lida para não lida, não
  // a cada e-mail (um cliente que manda cinco seguidos gera um aviso só).
  let becameUnread = false;
  try {
    await adminDb.runTransaction(async (tx) => {
      const [snap, msgSnap] = await Promise.all([tx.get(convRef), tx.get(msgRef)]);
      if (msgSnap.exists) return; // gravado por um reenvio que chegou junto
      becameUnread = snap.data()?.unread !== true;
      const customerName = senderAuth === 'pass' || !snap.data()?.customerName ? headerName : undefined;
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
        { merge: true }
      );

      tx.set(msgRef, {
        direction: 'inbound',
        from: customerEmail,
        to: process.env.EMAIL_CONTATO_ADDRESS || 'contato@mikma.com.br',
        subject,
        text,
        ...(html ? { html } : {}),
        attachments: savedAttachments,
        senderAuth,
        createdAt: now,
      });
    });
  } catch (err) {
    console.error('Erro ao salvar e-mail inbound:', err);
    return NextResponse.json({ error: 'Erro ao processar' }, { status: 500 });
  }

  if (becameUnread) await notifyTeam(convRef.id);

  return NextResponse.json({ ok: true });
}

/** Push e sino da equipe. Sem nome nem e-mail do cliente no texto (o título vai para o log). */
async function notifyTeam(convId: string): Promise<void> {
  const url = `/painel/mensagens?c=${encodeURIComponent(convId)}`;
  await notifySeller({ title: 'Nova mensagem de cliente', body: 'Responda em Mensagens no painel', url, data: { event: 'new_message' } });
  try {
    await adminDb.collection('notifications').doc('seller').collection('items').add({
      type: 'new_message',
      message: 'Nova mensagem de cliente no atendimento',
      url,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.warn('[email-inbound] aviso no sino falhou:', err);
  }
}
