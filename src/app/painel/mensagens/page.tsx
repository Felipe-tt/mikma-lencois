'use client';
import { collection, query, orderBy, onSnapshot, doc, updateDoc, limit } from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { EmailHtmlFrame } from '@/components/painel/EmailHtmlFrame';
import { MensagensSkeleton } from '@/components/painel/PainelAreaSkeletons';
import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconMail, IconMessages, IconAlert, IconTrash } from '@/components/ui/Icon';
import { attachmentLabel, attachmentPath } from '@/lib/email/attachments';
import { db } from '@/lib/firebase/db';
import { useClientValue, useMediaQuery } from '@/lib/hooks/useClientOnly';
import { callApi } from '@/lib/platform/callApi';
import { escapeHtml, htmlToText } from '@/lib/shared/html';
import { formatTsDateTime } from '@/lib/utils/format';
import type { EmailMessage, EmailAttachment, Conversation } from '@/types';

const PAGE = 30;

export default function PainelMensagens() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  // De 30 em 30: antes o listener trazia todas as conversas já recebidas,
  // e o painel ficava mais lento a cada e-mail.
  const [pageSize, setPageSize] = useState(PAGE);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    return onSnapshot(
      query(collection(db, 'conversations'), orderBy('lastMessageAt', 'desc'), limit(pageSize)),
      snap => {
        setConversations(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Conversation));
        setHasMore(snap.size >= pageSize);
        setLoading(false);
        setLoadingMore(false);
        setLoadError(false);
      },
      err => {
        console.error('[mensagens] onSnapshot:', err);
        setLoading(false);
        setLoadingMore(false);
        setLoadError(true);
      },
    );
  }, [pageSize]);

  const selected = useMemo(() => conversations.find(c => c.id === selectedId) ?? null, [conversations, selectedId]);

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [readError, setReadError] = useState('');

  // Conversa aberta e não lida vira lida. Antes só o clique na lista
  // marcava: aberta pelo link do aviso (?c=) ou recebendo e-mail novo
  // enquanto estava na tela, a bolinha e o contador ficavam acesos. Com a
  // aba em segundo plano, espera a equipe voltar para ela.
  const unreadOpenId = selected?.unread ? selected.id : null;
  useEffect(() => {
    if (!unreadOpenId) return;
    let done = false;
    const mark = () => {
      if (done || document.visibilityState !== 'visible') return;
      done = true;
      // Marcar como lida não pode falhar calado: antes uma falha (rede,
      // permissão) virava erro solto no console e a bolinha de não lida
      // continuava sem a equipe saber por quê.
      updateDoc(doc(db, 'conversations', unreadOpenId), { unread: false }).catch(err => {
        console.error('[mensagens] marcar como lida:', err);
        setReadError('Não foi possível marcar a conversa como lida. Verifique sua conexão.');
      });
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [unreadOpenId]);

  async function deleteConversation(conv: Conversation, e?: React.MouseEvent) {
    e?.stopPropagation();
    const { confirmed } = await confirmDialog({
      message: `Excluir conversa com ${conv.customerName || conv.customerEmail}?`,
      detail: 'Todas as mensagens dessa conversa serão apagadas permanentemente. Essa ação não pode ser desfeita.',
      variant: 'danger',
      confirmLabel: 'Excluir conversa',
    });
    if (!confirmed) return;

    setDeletingId(conv.id);
    try {
      const { res, data } = await callApi(`/api/painel/conversations/${conv.id}`, { method: 'DELETE' });
      if (!res.ok) {
        throw new Error(data.error || 'Erro ao excluir a conversa');
      }
      if (selectedId === conv.id) closeConversation();
    } catch (err) {
      await confirmDialog({
        message: 'Não foi possível excluir a conversa',
        // Erro da API vem em português; falha de rede ("Failed to fetch") não.
        detail:
          err instanceof Error && !(err instanceof TypeError) ? err.message : 'Confira a internet e tente de novo.',
        alertOnly: true,
      });
    } finally {
      setDeletingId(null);
    }
  }

  // Conversa aberta fica na URL (?c=id): no celular o gesto de voltar
  // fecha a conversa em vez de sair de Mensagens (e perder a resposta).
  const pushedRef = useRef(false);
  useEffect(() => {
    const sync = () => {
      const c = new URLSearchParams(window.location.search).get('c');
      setSelectedId(c);
      if (!c) pushedRef.current = false;
    };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  function closeConversation() {
    if (pushedRef.current) {
      window.history.back();
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('c');
    window.history.replaceState(window.history.state, '', url);
    setSelectedId(null);
  }

  function openConversation(conv: Conversation) {
    const url = new URL(window.location.href);
    url.searchParams.set('c', conv.id);
    // Trocar de conversa substitui a entrada; abrir a primeira cria uma.
    if (selectedId) window.history.replaceState(window.history.state, '', url);
    else {
      window.history.pushState(window.history.state, '', url);
      pushedRef.current = true;
    }
    setSelectedId(conv.id);
    setReadError('');
  }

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
              conversations.map(conv => (
                <div key={conv.id} className="group relative">
                  <button
                    onClick={() => openConversation(conv)}
                    aria-current={selectedId === conv.id ? 'true' : undefined}
                    className={`border-mist w-full border-b px-4 py-3.5 text-left transition-colors sm:pr-12 ${
                      selectedId === conv.id ? 'bg-ink text-paper' : 'hover:bg-warm active:bg-warm'
                    }`}
                  >
                    <div className="mb-1 flex items-center gap-2">
                      {/* Avatar inicial */}
                      <div
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold sm:text-[12px] ${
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
                        <span className="shrink-0 rounded-full bg-clay px-2 py-0.5 text-[13px] font-semibold text-paper sm:text-[12px]">
                          Nova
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
                    <p
                      className={`mt-1 pl-9 text-[13px] sm:text-[12px] ${
                        selectedId === conv.id ? 'text-paper/60' : 'text-faint'
                      }`}
                    >
                      {formatTsDateTime(conv.lastMessageAt)}
                    </p>
                  </button>

                  <button
                    onClick={e => deleteConversation(conv, e)}
                    disabled={deletingId === conv.id}
                    aria-label={`Excluir conversa com ${conv.customerName || conv.customerEmail}`}
                    title="Excluir conversa"
                    className={`absolute top-1.5 right-1 hidden h-11 w-11 items-center justify-center rounded-full opacity-100 transition-opacity focus-visible:opacity-100 disabled:opacity-60 sm:flex sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${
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
              ))
            )}
            {hasMore && (
              <div className="p-3">
                <button
                  onClick={() => {
                    setLoadingMore(true);
                    setPageSize(n => n + PAGE);
                  }}
                  disabled={loadingMore}
                  className="border border-mist inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full text-[15px] font-semibold text-mid transition-colors hover:bg-warm disabled:opacity-60 sm:text-[12px]"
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

function ConversationThread({
  conversation,
  onBack,
  onDelete,
  deleting,
}: {
  conversation: Conversation;
  onBack: () => void;
  onDelete: () => void;
  deleting: boolean;
}) {
  const [messages, setMessages] = useState<EmailMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [reply, setReply] = useState('');
  // Dica do Ctrl+Enter só com mouse/teclado; no celular não faz sentido.
  const finePointer = useMediaQuery('(pointer: fine)');
  // No Mac o atalho é ⌘+Enter (o Ctrl também funciona, mas ninguém tenta).
  const mac = useClientValue(() => /Mac|iP(hone|ad|od)/.test(navigator.platform || navigator.userAgent), false);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const [subject, setSubject] = useState('');
  const [showSubject, setShowSubject] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  // E-mail em HTML ganha a altura depois de carregar: quem estava no fim da
  // conversa continua no fim; quem rolou para cima não é puxado. Só rolar
  // para cima solta do fim (a rolagem suave até o fim não conta).
  const atBottomRef = useRef(true);
  const lastTopRef = useRef(0);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const keepAtBottom = useCallback(() => {
    const el = scrollerRef.current;
    if (el && atBottomRef.current) el.scrollTop = el.scrollHeight;
  }, []);

  // Trocar de conversa remonta este componente (key no pai): estado e
  // rolagem já começam do zero.
  useEffect(() => {
    return onSnapshot(
      query(collection(db, 'conversations', conversation.id, 'messages'), orderBy('createdAt', 'asc')),
      snap => {
        const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() }) as EmailMessage);
        setMessages(msgs);
        setLoading(false);
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 80);
      },
      err => {
        console.error('[mensagens] conversa:', err);
        setLoading(false);
        setError('Não foi possível carregar esta conversa. Verifique sua conexão.');
      },
    );
  }, [conversation.id]);

  async function handleSend() {
    const text = reply.trim();
    if (!text || sending) return;
    setSending(true);
    setError('');
    try {
      const { res, data: e } = await callApi('/api/email/send', {
        method: 'POST',
        body: {
          conversationId: conversation.id,
          text,
          ...(subject.trim() ? { subject: subject.trim() } : {}),
        },
      });
      if (!res.ok) {
        setError(e.error || 'A mensagem não saiu. Tente de novo.');
      } else {
        setReply('');
        setSubject('');
        setShowSubject(false);
        setShowPreview(false);
      }
    } catch (err) {
      // Falha de rede chega como "Failed to fetch": a frase em inglês não
      // dizia nada. Só a sessão expirada (do callApi) passa como veio.
      const sessao = err instanceof Error && err.message.startsWith('Sua sessão expirou');
      setError(sessao ? (err as Error).message : 'A mensagem não saiu. Confira a internet e tente de novo.');
    } finally {
      setSending(false);
      // O botão desabilitado enquanto envia tira o foco da página: a próxima
      // resposta começa de novo na caixa, sem precisar clicar nela. No
      // celular, só se ela já tinha o foco (não abre o teclado sozinho).
      if (finePointer || document.activeElement === replyRef.current) {
        requestAnimationFrame(() => replyRef.current?.focus({ preventScroll: true }));
      }
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleSend();
    }
  }

  // Gera preview HTML igual ao template do servidor
  function previewHtml(text: string): string {
    const bodyHtml = text
      .split(/\n\n+/)
      // Escapado: o preview usa dangerouslySetInnerHTML.
      .map(p => `<p style="margin:0 0 14px;line-height:1.65;">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
      .join('');
    return `<div style="font-family:Helvetica,Arial,sans-serif;background:#F5F0EB;padding:24px 16px;">
      <div style="max-width:560px;margin:0 auto;">
        <div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:16px;">
          <span style="font-family:Georgia,serif;font-size:18px;color:#1E1208;">Mikma Lençóis</span>
          <span style="font-size:10px;color:#9C8B7C;letter-spacing:.1em;text-transform:uppercase;">Blumenau, SC</span>
        </div>
        <div style="background:#fff;padding:28px 28px 20px;border-top:3px solid #C4714A;">
          <div style="font-size:14px;color:#2C1F14;">${bodyHtml}</div>
        </div>
        <div style="background:#fff;padding:0 28px 24px;">
          <div style="border-top:1px solid #EDE6DC;padding-top:16px;display:flex;justify-content:space-between;align-items:flex-start;">
            <div style="font-size:12px;color:#705A48;line-height:1.6;">
              <strong style="color:#1E1208;">Mikma Lençóis</strong><br>
              contato@mikma.com.br<br>
              <span style="color:#C4714A;">mikma.com.br</span>
            </div>
            <span style="font-family:Georgia,serif;font-size:26px;color:#E6DFD5;font-style:italic;">M</span>
          </div>
        </div>
      </div>
    </div>`;
  }

  return (
    <div className="flex h-full animate-fade-in flex-col overflow-hidden">
      {/* Header */}
      <div className="border-mist bg-paper flex shrink-0 items-center gap-3 border-b px-4 py-3">
        <button
          onClick={onBack}
          aria-label="Voltar para a lista de conversas"
          className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-mid transition-colors hover:bg-warm hover:text-ink sm:hidden"
        >
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
        </button>

        {/* Avatar */}
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-mist text-[15px] font-bold text-mid sm:text-[13px]">
          {(conversation.customerName || conversation.customerEmail)[0].toUpperCase()}
        </div>

        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] leading-tight font-semibold text-ink">
            {conversation.customerName || conversation.customerEmail}
          </p>
          {conversation.customerName && (
            <p className="truncate text-[15px] text-mid sm:text-[13px]">{conversation.customerEmail}</p>
          )}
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
          className={`border -mr-1 inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-3 text-[15px] font-semibold transition-colors sm:text-[13px] lg:hidden ${
            showOptions ? 'border-ink bg-warm text-ink' : 'border-mist text-mid hover:bg-warm hover:text-ink'
          }`}
        >
          Mais opções
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className={`transition-transform duration-200 motion-reduce:transition-none ${showOptions ? 'rotate-180' : ''}`}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
          </svg>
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
          <div aria-busy="true" aria-label="Carregando mensagens" className="flex animate-pulse flex-col gap-4">
            <div className="border border-mist bg-white h-16 w-[70%] self-start rounded-2xl rounded-br-md dark:bg-warm" />
            <div className="h-12 w-[55%] self-end rounded-2xl rounded-bl-md bg-mist" />
            <div className="border border-mist bg-white h-10 w-[45%] self-start rounded-2xl rounded-br-md dark:bg-warm" />
          </div>
        ) : messages.length === 0 ? (
          <p className="mt-8 text-center text-[13px] text-faint sm:text-[12px]">Nenhuma mensagem nesta conversa.</p>
        ) : (
          messages.map(msg => <MessageBubble key={msg.id} convId={conversation.id} msg={msg} onLayout={keepAtBottom} />)
        )}
        <div ref={bottomRef} />
      </div>

      {/* Área de resposta */}
      <div className="border-mist bg-paper shrink-0 border-t">
        {/* Preview do e-mail */}
        {showPreview && reply.trim() && (
          <div className="border-mist max-h-[280px] overflow-y-auto border-b">
            <div className="flex items-center justify-between bg-warm px-4 py-2">
              <p className="text-[15px] font-semibold text-mid sm:text-[13px]">Assim o cliente vai receber</p>
              <button
                onClick={() => setShowPreview(false)}
                className="-my-2 min-h-11 px-2 text-[15px] font-semibold text-mid hover:text-ink sm:text-[14px]"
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
                className="min-h-11 shrink-0 px-1 text-[15px] text-mid hover:text-ink sm:text-[14px]"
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

          {/* Barra de ações */}
          <div className="flex items-center justify-between gap-2">
            {/* Sem quebrar "+ Assunto" e "Ver como fica" em duas linhas no
                celular: o que não cabe ao lado do Enviar desce inteiro. */}
            <div className="flex min-w-0 flex-wrap items-center gap-x-4">
              {!showSubject && (
                <button
                  onClick={() => setShowSubject(true)}
                  className="min-h-11 text-[15px] whitespace-nowrap text-mid transition-colors hover:text-ink sm:text-[14px]"
                >
                  + Assunto
                </button>
              )}
              {reply.trim() && (
                <button
                  onClick={() => setShowPreview(v => !v)}
                  className="min-h-11 text-[15px] whitespace-nowrap text-mid transition-colors hover:text-ink sm:text-[14px]"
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
    </div>
  );
}

/* ─── Bubble ──────────────────────────────────────────────────────────────── */

/**
 * Endereço de cada anexo. Os anexos ficam privados no Storage: só a equipe
 * logada consegue o endereço (storage.rules). Anexo antigo, ainda sem o
 * endereço privado, usa a URL pública de antes até a limpeza diária fechar.
 */
function useAttachmentUrls(attachments: EmailAttachment[]): Array<string | null> {
  const [urls, setUrls] = useState<Array<string | null>>([]);
  const key = attachments.map(a => a.path ?? a.url ?? '').join('|');
  useEffect(() => {
    if (!key) return;
    let alive = true;
    (async () => {
      const [{ storage }, { ref, getDownloadURL }] = await Promise.all([
        import('@/lib/firebase/storage'),
        import('firebase/storage'),
      ]);
      const out = await Promise.all(
        attachments.map(async a => {
          const path = attachmentPath(a);
          const url = path ? await getDownloadURL(ref(storage, path)).catch(() => null) : null;
          return url ?? a.url ?? null;
        }),
      );
      if (alive) setUrls(out);
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return urls;
}

/**
 * E-mail recebido sem anexo: busca de novo no Resend. Até dez/2026 a lista
 * vinha do endpoint errado e nenhum anexo era guardado.
 */
function FetchAttachments({ convId, msgId }: { convId: string; msgId: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'none' | 'error'>('idle');
  const [error, setError] = useState('');
  async function run() {
    setState('busy');
    try {
      const { res, data } = await callApi<{ count: number }>(
        `/api/painel/conversations/${encodeURIComponent(convId)}/anexos`,
        { method: 'POST', body: { messageId: msgId } },
      );
      if (!res.ok) {
        setError(data.error ?? 'Não deu para buscar os anexos.');
        setState('error');
        return;
      }
      // Com anexo, a mensagem se atualiza sozinha (onSnapshot) e este botão some.
      if (!data.count) setState('none');
    } catch (err) {
      setError(
        err instanceof Error && !(err instanceof TypeError)
          ? err.message
          : 'Não deu para buscar os anexos. Confira a internet e tente de novo.',
      );
      setState('error');
    }
  }
  if (state === 'none') {
    return <span className="text-[13px] text-faint sm:text-[12px]">Este e-mail não tem anexos.</span>;
  }
  return (
    <span className="flex flex-wrap items-center gap-x-2 text-[13px] sm:text-[12px]">
      <button
        type="button"
        onClick={run}
        disabled={state === 'busy'}
        className="-my-2 min-h-11 text-faint underline underline-offset-2 hover:text-mid disabled:opacity-60"
      >
        {state === 'busy' ? 'Buscando…' : 'Ver anexos deste e-mail'}
      </button>
      {state === 'error' && (
        <span role="alert" className="text-red-600">
          {error}
        </span>
      )}
    </span>
  );
}

function MessageBubble({ convId, msg, onLayout }: { convId: string; msg: EmailMessage; onLayout: () => void }) {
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
      <p className="px-1 text-[13px] font-semibold text-mid sm:text-[12px]">
        {isOut ? 'Você respondeu' : 'Cliente escreveu'}
      </p>

      {/* Assunto (só inbound) */}
      {!isOut && (msg as { subject?: string }).subject && (
        <p className="px-1 text-[13px] text-faint sm:text-[12px]">Assunto: {(msg as { subject?: string }).subject}</p>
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
              className="border border-mist bg-white flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-medium text-mid transition-colors hover:bg-warm sm:text-[12px] dark:bg-warm"
            >
              <svg
                aria-hidden="true"
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
              <span className="truncate">{attachmentLabel(att.filename)}</span>
            </a>
          ))}
        </div>
      )}

      <span className="flex items-center gap-3">
        <span className="text-[13px] text-faint sm:text-[12px]">{formatTsDateTime(msg.createdAt)}</span>
        {!isOut && attachments.length === 0 && <FetchAttachments convId={convId} msgId={msg.id} />}
      </span>
    </div>
  );
}
