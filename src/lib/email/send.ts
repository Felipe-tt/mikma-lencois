import { Resend } from 'resend';

import { emailLayout, emailParagraph, emailSignature } from '@/lib/email/layout';
import { escapeHtml } from '@/lib/shared/html';

let _resend: Resend | null = null;
export function getResend(): Resend {
  if (!_resend) {
    const key = process.env.RESEND_API_KEY;
    if (!key) throw new Error('RESEND_API_KEY não configurada');
    _resend = new Resend(key);
  }
  return _resend;
}

const STORE_NAME = 'Mikma Lençóis';
const NOREPLY_ADDRESS = process.env.RESEND_FROM_EMAIL || 'noreply@mikma.com.br';
const CONTACT_ADDRESS = process.env.EMAIL_CONTATO_ADDRESS || 'contato@mikma.com.br';

interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** 'contato' usa o remetente de suporte (para respostas de conversa); 'noreply' para avisos automáticos. */
  from?: 'noreply' | 'contato';
  replyTo?: string;
  /** Repetir com a mesma chave não manda o e-mail outra vez (24 h no Resend). */
  idempotencyKey?: string;
  /** Anexos; com contentId viram imagem embutida, referenciada no HTML por cid:. */
  attachments?: EmailAttachment[];
  /**
   * E-mail não essencial (lembrete de avaliação, avise-me): cabeçalhos de
   * descadastro em um clique, de unsubscribeHeaders(email). Quem chama
   * confere antes se o destinatário saiu da lista (isOptedOut) e põe o link
   * no rodapé.
   */
  headers?: Record<string, string>;
}

/**
 * Assunto numa linha só: nome de produto ou assunto digitado com quebra de
 * linha não pode virar cabeçalho extra, e espaço repetido parece spam.
 */
export function cleanSubject(subject: string): string {
  return subject
    .replace(/[\r\n\t\u0000-\u001F\u007F\u2028\u2029]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, 200);
}

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
  contentId?: string;
}

/**
 * HTML das respostas da loja ao cliente (conversas do painel). Usa o mesmo
 * layout dos e-mails de pedido; antes era um terceiro modelo, de 580px, com
 * cores de rodapé sem contraste.
 */
function buildReplyHtml(text: string): string {
  // Escapa antes: "<", "&" ou "<nome do cupom>" no texto quebravam o e-mail.
  const bodyHtml = text
    .split(/\n\n+/)
    .map(paragraph => emailParagraph(escapeHtml(paragraph).replace(/\n/g, '<br>')))
    .join('');
  const preview = text.replace(/\s+/g, ' ').trim().slice(0, 110);
  return emailLayout(
    `
    <div style="padding:32px 28px 8px;">${bodyHtml}</div>
    ${emailSignature()}`,
    { preheader: preview },
  );
}

/** Envia um e-mail via Resend. Lança erro se a API key não estiver configurada ou o envio falhar. */
export async function sendEmail({
  to,
  subject,
  text,
  html,
  from = 'noreply',
  replyTo,
  attachments,
  headers,
  idempotencyKey,
}: SendEmailInput) {
  const resend = getResend();

  // Se não vier HTML customizado, gera o template padrão bonito
  const finalHtml = html ?? buildReplyHtml(text);

  const payload = {
    from: from === 'contato' ? `${STORE_NAME} <${CONTACT_ADDRESS}>` : `${STORE_NAME} <${NOREPLY_ADDRESS}>`,
    to,
    subject: cleanSubject(subject),
    text,
    html: finalHtml,
    // Resposta ao noreply se perdia: o rodapé convida a responder. Sem
    // replyTo explícito, vai para o contato da loja.
    replyTo: replyTo || CONTACT_ADDRESS,
    ...(attachments?.length ? { attachments } : {}),
    ...(headers ? { headers } : {}),
  };
  const { data, error } = await (idempotencyKey
    ? resend.emails.send(payload, { idempotencyKey })
    : resend.emails.send(payload));
  if (error) {
    // `code` = nome do erro do Resend (validation_error, rate_limit_exceeded…):
    // quem chama distingue e-mail inválido de falha passageira.
    throw Object.assign(new Error(error.message), { code: error.name });
  }
  return data;
}

/** true se o envio de e-mail estiver configurado (evita erros em ambientes sem a env var, ex: preview). */
export function emailEnabled(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}
