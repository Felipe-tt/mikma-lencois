import type { Resend } from 'resend';

import { isInlineImage } from '@/lib/email/attachments';
import { adminStorage } from '@/lib/firebase/admin';
import { rateLimit } from '@/lib/platform/rateLimit';
import { privateFileMetadata } from '@/lib/platform/storageFiles';
import type { EmailAttachment } from '@/types';

/** Anexo maior que isso não é guardado (e-mail de atendimento não precisa). */
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
/** Anexos guardados por e-mail: o resto fica de fora (o painel avisa quantos vieram). */
export const MAX_ATTACHMENTS_PER_EMAIL = 10;
/**
 * Anexos que os e-mails recebidos guardam por dia, somando todos. Qualquer
 * um manda e-mail para o contato, e o limite por remetente não segura quem
 * troca o endereço a cada envio: sem teto, cada e-mail enchia o Storage
 * (guardado por 5 anos) com anexos de até 20 MB. Passou disso, o e-mail
 * entra sem anexo e a equipe busca pelo botão "Buscar anexos", que não
 * conta aqui.
 */
export const ATTACHMENTS_PER_DAY = 60;

/**
 * Baixa um anexo pelo download_url do Resend e salva no Firebase Storage.
 * As URLs do Resend expiram; o Storage fica. Privado: só a equipe abre, pelo
 * painel (storage.rules). Fora imagem comum, o navegador baixa em vez de
 * abrir (um HTML anexado não roda como página).
 */
async function uploadToStorage(
  downloadUrl: string,
  filename: string,
  contentType: string,
  emailId: string,
): Promise<{ path: string; inline: boolean }> {
  const res = await fetch(downloadUrl, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Falha ao baixar anexo ${filename}: ${res.status}`);
  if (Number(res.headers.get('content-length') ?? 0) > MAX_ATTACHMENT_BYTES) {
    throw new Error(`Anexo grande demais: ${filename}`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_ATTACHMENT_BYTES) throw new Error(`Anexo grande demais: ${filename}`);
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  const path = `email-attachments/${emailId.replace(/[^\w-]/g, '_')}/${Date.now()}_${safeName}`;
  const inline = isInlineImage(contentType);
  await adminStorage
    .bucket()
    .file(path)
    .save(buffer, {
      metadata: {
        contentType,
        ...(inline ? {} : { contentDisposition: `attachment; filename="${safeName}"` }),
        metadata: privateFileMetadata(),
      },
    });
  return { path, inline };
}

/**
 * Anexos de um e-mail RECEBIDO, já guardados no Storage. A lista vem do
 * endpoint de recebidos (emails.receiving.attachments); o de enviados
 * (emails.attachments) não acha e-mail recebido, e por isso nenhum anexo
 * chegava ao painel. Imagem colada no corpo já está no HTML (data:) e não
 * vira anexo. `ok` é false quando a lista não veio (tente de novo depois).
 */
export async function saveInboundAttachments(
  resend: Resend,
  emailId: string,
  rawHtml: string,
  { cotaDiaria = false }: { cotaDiaria?: boolean } = {},
): Promise<{ ok: boolean; attachments: EmailAttachment[] }> {
  let list: Array<{ filename?: string; content_type: string; content_id?: string; download_url?: string }>;
  try {
    const { data, error } = await resend.emails.receiving.attachments.list({ emailId });
    if (error || !Array.isArray(data?.data)) {
      console.warn('Falha ao listar anexos:', error);
      return { ok: false, attachments: [] };
    }
    list = data.data;
  } catch (err) {
    console.warn('Falha ao listar anexos:', err);
    return { ok: false, attachments: [] };
  }

  const files = list
    .filter(att => att.download_url && !(att.content_id && rawHtml.includes(`data:${att.content_type}`)))
    .slice(0, MAX_ATTACHMENTS_PER_EMAIL);
  const saved: EmailAttachment[] = [];
  await Promise.all(
    files.map(async att => {
      if (!att.download_url) return;
      if (cotaDiaria && !(await rateLimit('email-anexos-dia', ATTACHMENTS_PER_DAY, 24 * 60 * 60_000))) return;
      // Anexo sem nome (alguns clientes mandam assim) antes quebrava no upload e sumia.
      const filename = att.filename || 'anexo';
      try {
        const { path, inline } = await uploadToStorage(att.download_url, filename, att.content_type, emailId);
        saved.push({ filename, contentType: att.content_type, path, isImage: inline });
      } catch (err) {
        console.warn('Falha ao salvar anexo:', filename, err);
      }
    }),
  );
  return { ok: true, attachments: saved };
}
