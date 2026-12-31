import { IconMail, IconTrash } from '@/components/ui/Icon';
import { readDraft } from '@/lib/platform/replyDraft';
import { dayBr, formatTsDateTime, TIME_ZONE } from '@/lib/utils/format';

import type { Mailbox } from './mailbox';
import { PAGE } from './mailboxPage';

/** "Hoje, 15:34", "Ontem, 9:10" ou a data inteira: mais fácil de ler na lista. */
function whenLabel(val: unknown): string {
  const d = typeof val === 'string' ? new Date(val) : null;
  if (!d || Number.isNaN(d.getTime())) return formatTsDateTime(val);
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE });
  const day = dayBr(d);
  if (day === dayBr(new Date())) return `Hoje, ${time}`;
  if (day === dayBr(new Date(Date.now() - 86_400_000))) return `Ontem, ${time}`;
  return formatTsDateTime(val);
}

// Lista de conversas, com carregar mais.
export function ConversationList({ f }: { f: Mailbox }) {
  const {
    conversations,
    selectedId,
    setPageSize,
    hasMore,
    loadingMore,
    setLoadingMore,
    selected,
    deletingId,
    deleteConversation,
    openConversation,
  } = f;
  return (
    <div
      className={`border-mist flex w-full shrink-0 flex-col overflow-hidden border-r sm:w-[300px] ${selected ? 'hidden sm:flex' : ''}`}
    >
      <div className="border-mist shrink-0 border-b bg-warm px-4 py-3">
        <p className="text-[15px] font-semibold text-mid sm:text-[13px]">
          {hasMore
            ? 'Conversas mais recentes'
            : `${conversations.length} conversa${conversations.length !== 1 ? 's' : ''}`}
        </p>
      </div>

      <div className="flex-1 overflow-y-auto">
        {conversations.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <IconMail size={40} className="mx-auto mb-3 text-mist" />
            <p className="mb-1 text-[15px] font-semibold text-ink">Nenhuma mensagem ainda</p>
            <p className="text-[15px] leading-snug text-mid sm:text-[14px]">
              Quando alguém escrever para contato@mikma.com.br, a conversa aparece aqui.
            </p>
          </div>
        ) : (
          conversations.map(conv => {
            // Resposta começada e não enviada (ver replyDraft): aparece na
            // lista para a pessoa lembrar de terminar.
            const draft = selectedId === conv.id ? null : readDraft(conv.id);
            return (
              <div key={conv.id} className="group relative">
                <button
                  onClick={() => openConversation(conv)}
                  aria-current={selectedId === conv.id ? 'true' : undefined}
                  className={`border-mist w-full border-b px-4 py-3.5 text-left transition-colors sm:pr-12 ${
                    selectedId === conv.id
                      ? 'bg-ink text-paper'
                      : conv.unread
                        ? 'bg-clay/[0.06] hover:bg-warm active:bg-warm'
                        : 'hover:bg-warm active:bg-warm'
                  }`}
                >
                  <div className="mb-1 flex items-center gap-2">
                    {/* Avatar inicial */}
                    <div
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold sm:text-[12px] ${
                        selectedId === conv.id ? 'bg-paper/20 text-paper' : 'bg-mist text-mid'
                      }`}
                    >
                      {(conv.customerName || conv.customerEmail)[0].toUpperCase()}
                    </div>
                    <span
                      className={`flex-1 truncate text-[15px] ${conv.unread ? 'font-bold' : 'font-semibold'} ${
                        selectedId === conv.id ? 'text-paper' : 'text-ink'
                      }`}
                    >
                      {conv.customerName || conv.customerEmail}
                    </span>
                    {conv.unread && (
                      <span className="shrink-0 rounded-full bg-clay px-2 py-0.5 text-sm font-semibold text-paper sm:text-[12px]">
                        Não lida
                      </span>
                    )}
                  </div>
                  <p
                    className={`truncate pl-9 text-[15px] sm:text-[14px] ${
                      selectedId === conv.id ? 'text-paper/75' : 'text-mid'
                    }`}
                  >
                    {conv.lastMessagePreview || '-'}
                  </p>
                  {draft && (
                    <p className="mt-1 truncate pl-9 text-[15px] font-semibold text-clay-d sm:text-[13px]">
                      Sua resposta não enviada: {draft.text.trim() || draft.subject.trim()}
                    </p>
                  )}
                  <p
                    className={`mt-1 pl-9 text-sm sm:text-[12px] ${
                      selectedId === conv.id ? 'text-paper/60' : 'text-faint'
                    }`}
                  >
                    {whenLabel(conv.lastMessageAt)}
                  </p>
                </button>

                <button
                  onClick={e => deleteConversation(conv, e)}
                  disabled={deletingId === conv.id}
                  aria-label={`Excluir conversa com ${conv.customerName || conv.customerEmail}`}
                  title="Excluir conversa"
                  className={`absolute top-1 right-1 hidden h-12 w-12 items-center justify-center rounded-full opacity-100 transition-opacity focus-visible:opacity-100 disabled:opacity-60 sm:flex sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${
                    selectedId === conv.id ? 'text-paper/50 hover:text-paper' : 'text-faint hover:text-red-500'
                  }`}
                >
                  {deletingId === conv.id ? (
                    <span className="border h-3.5 w-3.5 animate-spin rounded-full border-current border-t-transparent" />
                  ) : (
                    <IconTrash size={14} />
                  )}
                </button>
              </div>
            );
          })
        )}
        {hasMore && (
          <div className="p-3">
            <button
              onClick={() => {
                setLoadingMore(true);
                setPageSize(n => n + PAGE);
              }}
              disabled={loadingMore}
              className="border border-mist inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-semibold text-mid transition-colors hover:bg-warm disabled:opacity-60 sm:text-[12px]"
            >
              {loadingMore ? (
                <>
                  <span className="spinner-dark" />
                  Carregando…
                </>
              ) : (
                'Carregar conversas mais antigas'
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
