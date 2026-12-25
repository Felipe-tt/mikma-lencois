import { IconArrowLeft, IconMail, IconTrash, IconChevronDown } from '@/components/ui/Icon';

import type { ThreadModel } from './threadModel';

// Cabeçalho da conversa: voltar, cliente, responder pelo e-mail e apagar.
export function ThreadHeader({ f }: { f: ThreadModel }) {
  const { onBack, conversation, messages, onDelete, deleting, showOptions, setShowOptions } = f;
  return (
    <>
      {/* Header */}
      {/* No celular o voltar e as opções ficam numa linha e o cliente na de
          baixo, com a largura toda: lado a lado, um e-mail comprido virava
          "maria.aparec…" e não dava para saber quem era. */}
      <div className="border-mist bg-paper flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 sm:flex-nowrap sm:py-3">
        <button
          type="button"
          onClick={onBack}
          className="-ml-2 inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl px-2 text-[15px] font-semibold text-mid transition-colors hover:bg-warm hover:text-ink active:bg-warm sm:hidden"
        >
          <IconArrowLeft size={18} />
          Conversas
        </button>

        <div className="order-last flex w-full min-w-0 items-center gap-3 pb-1 sm:order-none sm:w-auto sm:flex-1 sm:pb-0">
          {/* Avatar */}
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-mist text-[15px] font-bold text-mid sm:text-[13px]">
            {(conversation.customerName || conversation.customerEmail)[0].toUpperCase()}
          </div>

          <div className="min-w-0 flex-1">
            {conversation.customerName ? (
              <>
                <p className="text-[15px] leading-tight font-semibold break-words text-ink">
                  {conversation.customerName}
                </p>
                <p className="text-[15px] break-all text-mid sm:truncate sm:text-[13px]">
                  {conversation.customerEmail}
                </p>
              </>
            ) : (
              <p className="text-[15px] leading-snug font-semibold break-all text-ink">{conversation.customerEmail}</p>
            )}
          </div>
        </div>

        {/* No desktop, as duas ações com texto ao lado. */}
        <div className="hidden shrink-0 items-center gap-1 lg:flex">
          <span className="mr-1 text-[13px] text-faint sm:text-[12px]">
            {messages.length} mensage{messages.length !== 1 ? 'ns' : 'm'}
          </span>
          <a
            href={`mailto:${conversation.customerEmail}`}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-[15px] font-semibold text-mid transition-colors hover:bg-warm hover:text-ink sm:text-[13px]"
          >
            <IconMail size={15} />
            Abrir no e-mail
          </a>
          <button
            type="button"
            onClick={onDelete}
            disabled={deleting}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-[15px] font-semibold text-mid transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-60 sm:text-[13px] dark:hover:bg-red-500/10"
          >
            {deleting ? (
              <span className="border h-3.5 w-3.5 animate-spin rounded-full border-current border-t-transparent" />
            ) : (
              <IconTrash size={14} />
            )}
            Excluir
          </button>
        </div>

        {/* No celular os ícones sozinhos não diziam o que faziam, e com
            texto espremiam o nome do cliente: ficam em "Mais opções". */}
        <button
          type="button"
          onClick={() => setShowOptions(v => !v)}
          aria-expanded={showOptions}
          aria-controls="conversa-opcoes"
          className={`border -mr-1 ml-auto inline-flex min-h-12 shrink-0 items-center gap-1 rounded-full px-3 text-[15px] font-semibold transition-colors sm:text-[13px] lg:hidden ${
            showOptions ? 'border-ink bg-warm text-ink' : 'border-mist text-mid hover:bg-warm hover:text-ink'
          }`}
        >
          Mais opções
          <IconChevronDown
            size={14}
            strokeWidth={2}
            className={`transition-transform duration-200 motion-reduce:transition-none ${showOptions ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {showOptions && (
        <div
          id="conversa-opcoes"
          className="border-mist flex shrink-0 animate-fade-in flex-col gap-2 border-b bg-warm/60 px-4 py-2.5 lg:hidden"
        >
          <a
            href={`mailto:${conversation.customerEmail}`}
            className="border border-mist bg-paper flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-4 text-[15px] font-semibold text-ink transition-colors active:bg-warm sm:text-[14px]"
          >
            <IconMail size={16} />
            Abrir no e-mail
          </a>
          <button
            type="button"
            onClick={onDelete}
            disabled={deleting}
            className="border bg-paper flex min-h-12 w-full items-center justify-center gap-2 rounded-full border-red-200 px-4 text-[15px] font-semibold text-red-700 transition-colors active:bg-red-50 disabled:opacity-60 sm:text-[14px] dark:border-red-500/40 dark:text-red-300"
          >
            {deleting ? (
              <span className="border h-3.5 w-3.5 animate-spin rounded-full border-current border-t-transparent" />
            ) : (
              <IconTrash size={15} />
            )}
            Excluir conversa
          </button>
        </div>
      )}
    </>
  );
}
