import { MessageBubble } from './MessageBubble';
import type { ThreadModel } from './threadModel';

// Mensagens da conversa, rolando junto com as novas.
export function ThreadMessages({ f }: { f: ThreadModel }) {
  const { loading, conversation, messages, bottomRef, atBottomRef, lastTopRef, scrollerRef, keepAtBottom } = f;
  return (
    <>
      {/* Mensagens */}
      <div
        ref={scrollerRef}
        className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-5"
        onScroll={e => {
          const el = e.currentTarget;
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 48) atBottomRef.current = true;
          else if (el.scrollTop < lastTopRef.current) atBottomRef.current = false;
          lastTopRef.current = el.scrollTop;
        }}
      >
        {loading ? (
          // Balões no lugar do texto: a conversa chega no mesmo desenho.
          <div aria-busy="true" className="flex animate-pulse flex-col gap-4">
            <span className="sr-only">Carregando mensagens</span>
            <div className="border border-mist bg-white h-16 w-[70%] self-start rounded-2xl rounded-br-md dark:bg-warm" />
            <div className="h-12 w-[55%] self-end rounded-2xl rounded-bl-md bg-mist" />
            <div className="border border-mist bg-white h-10 w-[45%] self-start rounded-2xl rounded-br-md dark:bg-warm" />
          </div>
        ) : messages.length === 0 ? (
          <p className="mt-8 text-center text-[15px] text-mid sm:text-[12px]">Nenhuma mensagem nesta conversa.</p>
        ) : (
          messages.map(msg => <MessageBubble key={msg.id} convId={conversation.id} msg={msg} onLayout={keepAtBottom} />)
        )}
        <div ref={bottomRef} />
      </div>
    </>
  );
}
