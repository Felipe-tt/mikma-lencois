import { BusyLabel } from '@/components/ui/BusyLabel';
import { IconAlert } from '@/components/ui/Icon';

import type { ThreadModel } from './threadModel';

// Resposta: prévia do e-mail, assunto, texto e enviar.
export function ReplyArea({ f }: { f: ThreadModel }) {
  const {
    reply,
    setReply,
    finePointer,
    mac,
    replyRef,
    subject,
    setSubject,
    showSubject,
    setShowSubject,
    sending,
    sent,
    error,
    showPreview,
    setShowPreview,
    handleSend,
    handleKeyDown,
    previewHtml,
  } = f;
  return (
    <>
      {/* Área de resposta */}
      <div className="border-mist bg-paper shrink-0 border-t">
        {/* Preview do e-mail */}
        {showPreview && reply.trim() && (
          <div className="border-mist max-h-[280px] overflow-y-auto border-b">
            <div className="flex items-center justify-between bg-warm px-4 py-2">
              <p className="text-[15px] font-semibold text-mid sm:text-[13px]">Assim o cliente vai receber</p>
              <button
                onClick={() => setShowPreview(false)}
                className="-my-2 min-h-12 px-2 text-[15px] font-semibold text-mid hover:text-ink sm:text-[14px]"
              >
                Fechar
              </button>
            </div>
            <div className="pointer-events-none" dangerouslySetInnerHTML={{ __html: previewHtml(reply) }} />
          </div>
        )}

        <div className="flex flex-col gap-2 p-3">
          {error && (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-[15px] leading-snug font-medium text-red-700 sm:text-[14px]"
            >
              <IconAlert size={14} className="shrink-0" />
              {error}
            </p>
          )}

          {/* Assunto (opcional, expansível) */}
          {showSubject ? (
            <div className="flex items-center gap-2">
              <label htmlFor="msg-assunto" className="shrink-0 text-[15px] font-semibold text-mid sm:text-[14px]">
                Assunto
              </label>
              <input
                id="msg-assunto"
                value={subject}
                onChange={e => setSubject(e.target.value)}
                placeholder="Re: contato Mikma Lençóis"
                className="border border-mist bg-white min-w-0 flex-1 rounded-xl px-3 py-2 text-[16px] text-ink focus:border-clay-l/60 focus:ring-2 focus:ring-clay-l/20 focus:outline-none dark:bg-warm"
              />
              <button
                onClick={() => {
                  setShowSubject(false);
                  setSubject('');
                }}
                className="min-h-12 shrink-0 px-1 text-[15px] text-mid hover:text-ink sm:text-[14px]"
              >
                Remover
              </button>
            </div>
          ) : null}

          {/* Textarea */}
          {/* field-sizing: a caixa cresce com a resposta até ~10 linhas (onde
              o navegador não sabe, continua com 3 linhas e rola). */}
          <textarea
            ref={replyRef}
            value={reply}
            onChange={e => setReply(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              finePointer
                ? `Escreva aqui sua resposta… (${mac ? '⌘' : 'Ctrl'}+Enter para enviar)`
                : 'Escreva aqui sua resposta…'
            }
            aria-label="Sua resposta"
            rows={3}
            className="border border-mist bg-white [field-sizing:content] max-h-64 min-h-[5.25rem] w-full resize-none rounded-xl px-3 py-2.5 text-[16px] leading-snug text-ink placeholder:text-faint focus:border-clay-l/60 focus:ring-2 focus:ring-clay-l/20 focus:outline-none sm:text-[14px] dark:bg-warm"
          />

          {/* Sempre na tela (vazia quando não há o que dizer): o leitor de
              tela anuncia a troca. Enviou: diz que saiu. Escrevendo: lembra
              que o texto não se perde se sair da conversa. */}
          <p
            role="status"
            className={`min-h-5 px-1 text-[14px] leading-5 sm:text-[13px] ${sent && !reply.trim() ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'text-faint'}`}
          >
            {sent && !reply.trim()
              ? 'Resposta enviada. O cliente recebe no e-mail.'
              : reply.trim()
                ? 'Rascunho guardado neste aparelho até você enviar.'
                : ''}
          </p>

          {/* Barra de ações */}
          <div className="flex items-center justify-between gap-2">
            {/* Sem quebrar "+ Assunto" e "Ver como fica" em duas linhas no
                celular: o que não cabe ao lado do Enviar desce inteiro. */}
            <div className="flex min-w-0 flex-wrap items-center gap-x-4">
              {!showSubject && (
                <button
                  onClick={() => setShowSubject(true)}
                  className="min-h-12 text-[15px] whitespace-nowrap text-mid transition-colors hover:text-ink sm:text-[14px]"
                >
                  Mudar o assunto
                </button>
              )}
              {reply.trim() && (
                <button
                  onClick={() => setShowPreview(v => !v)}
                  className="min-h-12 text-[15px] whitespace-nowrap text-mid transition-colors hover:text-ink sm:text-[14px]"
                >
                  {showPreview ? 'Esconder' : 'Ver como fica'}
                </button>
              )}
            </div>

            <button
              onClick={handleSend}
              disabled={!reply.trim() || sending}
              aria-busy={sending || undefined}
              className="flex min-h-12 shrink-0 items-center gap-2 rounded-full bg-clay px-5 py-2.5 text-[15px] font-semibold text-paper transition-[background-color,opacity,transform] duration-150 hover:bg-clay-d active:scale-[0.97] disabled:opacity-40"
            >
              <BusyLabel busy={sending} idle="Enviar" busyText="Enviando…" spinner="light" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
