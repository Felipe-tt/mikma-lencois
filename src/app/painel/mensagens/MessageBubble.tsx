import { EmailHtmlFrame } from '@/components/panel/EmailHtmlFrame';
import { IconFile } from '@/components/ui/Icon';
import { attachmentLabel } from '@/lib/email/attachments';
import { htmlToText } from '@/lib/shared/html';
import { formatTsDateTime } from '@/lib/utils/format';
import type { EmailMessage, EmailAttachment } from '@/types';

import { useAttachmentUrls } from './attachmentUrls';
import { FetchAttachments } from './FetchAttachments';

export function MessageBubble({ convId, msg, onLayout }: { convId: string; msg: EmailMessage; onLayout: () => void }) {
  const isOut = msg.direction === 'outbound';
  const attachments: EmailAttachment[] = (msg.attachments as EmailAttachment[] | undefined) ?? [];
  const urls = useAttachmentUrls(attachments);
  const withUrl = attachments.map((att, i) => ({ att, url: urls[i] ?? null }));
  const images = withUrl.filter(a => a.att.isImage);
  const files = withUrl.filter(a => !a.att.isImage);

  const htmlContent = (msg as { html?: string }).html;
  const textContent = msg.text;

  // Usa text quando: não há HTML, ou o HTML resultante é só tags vazias/brancos
  const htmlIsEmpty = !htmlContent || htmlToText(htmlContent).trim().length === 0;
  const showHtml = !isOut && !htmlIsEmpty && !!htmlContent;

  return (
    <div
      className={`flex max-w-[88%] flex-col gap-1.5 ${isOut ? 'items-end self-end' : 'items-start self-start'} ${showHtml ? 'w-full' : ''}`}
    >
      {/* Quem escreveu, em palavras: só a cor do balão não dizia isso. */}
      <p className="px-1 text-[14px] font-semibold text-mid sm:text-[12px]">
        {isOut ? 'Você respondeu' : 'Cliente escreveu'}
      </p>

      {/* Assunto (só inbound) */}
      {!isOut && (msg as { subject?: string }).subject && (
        <p className="px-1 text-[14px] text-faint sm:text-[12px]">Assunto: {(msg as { subject?: string }).subject}</p>
      )}

      {/* Remetente sem SPF/DKIM/DMARC: o From pode ser falso. A frase diz o
          que fazer; a sigla fica só no detalhe, para quem cuida do site. */}
      {!isOut && msg.senderAuth === 'fail' && (
        <div
          role="alert"
          className="border rounded-lg border-red-300 bg-red-50 px-3 py-2.5 text-[15px] leading-snug text-red-800 sm:text-[14px] dark:bg-red-950 dark:text-red-200"
        >
          <p className="font-semibold">Cuidado: pode não ter sido o cliente que mandou este e-mail.</p>
          <p className="mt-1">
            Não mude pedido, endereço, dados nem pagamento por causa dele. Na dúvida, fale com o cliente pelo telefone
            do pedido.
          </p>
          <details className="mt-1.5 text-[15px] sm:text-[13px]">
            <summary className="cursor-pointer underline underline-offset-2">Detalhes para quem cuida do site</summary>
            <p className="mt-1">
              O e-mail não passou na checagem de remetente (SPF, DKIM ou DMARC). O endereço de quem enviou pode ser
              falso.
            </p>
          </details>
        </div>
      )}
      {!isOut && msg.senderAuth === 'none' && (
        <p className="px-1 text-[15px] text-faint sm:text-[13px]">Não deu para confirmar quem mandou este e-mail.</p>
      )}

      {/* Corpo. O HTML de quem escreveu fica num quadro sem scripts, com o
          balão desenhado lá dentro (EmailHtmlFrame). */}
      {showHtml ? (
        <EmailHtmlFrame html={htmlContent!} onResize={onLayout} />
      ) : (
        <div
          className={`rounded-2xl text-[15px] leading-relaxed ${
            isOut
              ? 'rounded-tl-2xl rounded-bl-md bg-ink px-4 py-3 text-paper'
              : 'bg-white border border-mist rounded-tr-2xl rounded-br-md px-4 py-3 text-ink dark:bg-warm'
          }`}
        >
          <p className="whitespace-pre-wrap">{textContent || '(mensagem vazia)'}</p>
        </div>
      )}

      {/* Imagens */}
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map(({ att, url }, i) =>
            url ? (
              <a key={i} href={url} target="_blank" rel="noopener noreferrer">
                <img
                  src={url}
                  alt={attachmentLabel(att.filename)}
                  className="border border-mist max-h-[160px] max-w-[200px] rounded-xl object-cover transition-opacity hover:opacity-90"
                />
              </a>
            ) : (
              <span
                key={i}
                aria-label={`Carregando ${attachmentLabel(att.filename)}`}
                className="border border-mist block h-[90px] w-[120px] rounded-xl bg-warm"
              />
            ),
          )}
        </div>
      )}

      {/* Outros arquivos */}
      {files.length > 0 && (
        <div className="flex w-full flex-col gap-1">
          {files.map(({ att, url }, i) => (
            <a
              key={i}
              href={url ?? undefined}
              aria-disabled={!url}
              target="_blank"
              rel="noopener noreferrer"
              className="border border-mist bg-white flex items-center gap-2 rounded-xl px-3 py-2 text-[14px] font-medium text-mid transition-colors hover:bg-warm sm:text-[12px] dark:bg-warm"
            >
              <IconFile size={12} strokeWidth={2} strokeLinejoin="miter" />
              <span className="truncate">{attachmentLabel(att.filename)}</span>
            </a>
          ))}
        </div>
      )}

      <span className="flex flex-wrap items-center gap-x-3">
        <span className="text-[14px] whitespace-nowrap text-faint sm:text-[12px]">
          {formatTsDateTime(msg.createdAt)}
        </span>
        {!isOut && attachments.length === 0 && <FetchAttachments convId={convId} msgId={msg.id} />}
      </span>
    </div>
  );
}
