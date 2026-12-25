'use client';
import { MensagensSkeleton } from '@/components/painel/PainelAreaSkeletons';
import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { IconMessages, IconAlert } from '@/components/ui/Icon';

import { ConversationList } from './ConversationList';
import { ConversationThread } from './ConversationThread';
import { useMailbox } from './mailbox';

export default function PainelMensagens() {
  const f = useMailbox();
  const { loadError, loading, readError, selected, closeConversation, deleteConversation, deletingId } = f;

  if (loadError) {
    return (
      <PanelErrorState message="Não foi possível carregar as mensagens." onRetry={() => window.location.reload()} />
    );
  }
  if (loading) return <MensagensSkeleton />;

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <h1 className="font-display text-2xl font-normal text-ink">Mensagens</h1>
        <p className="mt-1 text-[15px] leading-snug text-mid sm:text-[14px]">
          E-mails que os clientes mandam para a loja. Toque numa conversa para ler e responder.
        </p>
      </div>

      {readError && (
        <p
          role="alert"
          className="border mb-3 flex items-center gap-1.5 rounded-lg border-red-200 bg-red-50 px-4 py-2.5 text-[15px] font-semibold text-red-700 sm:text-[12px]"
        >
          <IconAlert size={11} />
          {readError}
        </p>
      )}

      {/* No celular desconta a barra de baixo (antes a caixa passava por trás dela). */}
      <div className="bg-paper border border-mist flex h-[calc(100dvh-var(--panel-tabbar-h)-env(safe-area-inset-bottom)-200px)] min-h-[380px] overflow-hidden rounded-xl lg:h-[calc(100vh-220px)] lg:min-h-[500px]">
        {/* ── Lista de conversas ── */}
        <ConversationList f={f} />

        {/* ── Thread ── */}
        <div className={`flex flex-1 flex-col overflow-hidden ${selected ? '' : 'hidden sm:flex'}`}>
          {selected ? (
            <ConversationThread
              key={selected.id}
              conversation={selected}
              onBack={closeConversation}
              onDelete={() => deleteConversation(selected)}
              deleting={deletingId === selected.id}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
              <IconMessages size={32} className="mx-auto mb-3 text-mist" />
              <p className="text-[15px] font-semibold text-ink sm:text-[14px]">Selecione uma conversa</p>
              <p className="text-[13px] text-faint sm:text-[12px]">As mensagens aparecem aqui.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ─── Thread component ────────────────────────────────────────────────────── */
