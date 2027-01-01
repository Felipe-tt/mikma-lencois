import { collection, query, orderBy, onSnapshot } from 'firebase/firestore';
import { useCallback, useEffect, useRef, useState } from 'react';

import { db } from '@/lib/firebase/db';
import { useClientValue, useMediaQuery } from '@/lib/hooks/useClientOnly';
import { useFlash } from '@/lib/hooks/useFlash';
import { callApi } from '@/lib/platform/callApi';
import { clearDraft, readDraft, writeDraft } from '@/lib/platform/replyDraft';
import { escapeHtml } from '@/lib/shared/html';
import type { EmailMessage, Conversation } from '@/types';

// Mensagens da conversa ao vivo, rolagem, resposta, assunto e envio.
export function useThreadState(conversation: Conversation) {
  const [messages, setMessages] = useState<EmailMessage[]>([]);
  const [loading, setLoading] = useState(true);
  // Rascunho guardado neste aparelho (ver replyDraft): a conversa só abre
  // no navegador, então ler o localStorage aqui não dá diferença com o servidor.
  const [draft] = useState(() => readDraft(conversation.id));
  const [reply, setReply] = useState(draft?.text ?? '');
  // Dica do Ctrl+Enter só com mouse/teclado; no celular não faz sentido.
  const finePointer = useMediaQuery('(pointer: fine)');
  // No Mac o atalho é ⌘+Enter (o Ctrl também funciona, mas ninguém tenta).
  const mac = useClientValue(() => /Mac|iP(hone|ad|od)/.test(navigator.platform || navigator.userAgent), false);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const [subject, setSubject] = useState(draft?.subject ?? '');
  const [showSubject, setShowSubject] = useState(!!draft?.subject.trim());
  const [sending, setSending] = useState(false);
  // "Resposta enviada" por alguns segundos: antes a caixa só esvaziava.
  const [sent, flashSent] = useFlash(4000);
  useEffect(() => {
    writeDraft(conversation.id, { text: reply, subject });
  }, [conversation.id, reply, subject]);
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
    let lastId: string | undefined;
    return onSnapshot(
      query(collection(db, 'conversations', conversation.id, 'messages'), orderBy('createdAt', 'asc')),
      snap => {
        const msgs = snap.docs.map(d => ({ id: d.id, ...d.data() }) as EmailMessage);
        setMessages(msgs);
        setLoading(false);
        // Só desce na primeira carga, para quem já está no fim ou na própria
        // resposta: abrir o anexo de um e-mail antigo jogava a tela para o fim.
        const last = msgs.at(-1);
        const ownReply = last?.direction === 'outbound' && last.id !== lastId;
        if (!lastId || ownReply || atBottomRef.current) {
          setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 80);
        }
        lastId = last?.id;
      },
      err => {
        console.error('[mensagens] conversa:', err);
        setLoading(false);
        setError('Não foi possível carregar esta conversa. Verifique sua conexão.');
      },
    );
  }, [conversation.id]);

  // O mesmo id enquanto o texto não muda: se a resposta do envio se perdeu,
  // tentar de novo não manda o e-mail duas vezes.
  const sendRef = useRef({ body: '', id: '' });

  async function handleSend() {
    const text = reply.trim();
    if (!text || sending) return;
    const body = `${subject.trim()}\n${text}`;
    if (sendRef.current.body !== body) sendRef.current = { body, id: crypto.randomUUID() };
    setSending(true);
    setError('');
    try {
      const { res, data: e } = await callApi('/api/email/send', {
        method: 'POST',
        body: {
          conversationId: conversation.id,
          text,
          sendId: sendRef.current.id,
          ...(subject.trim() ? { subject: subject.trim() } : {}),
        },
      });
      if (!res.ok) {
        setError(e.error || 'A mensagem não saiu. Tente de novo.');
      } else {
        clearDraft(conversation.id);
        sendRef.current = { body: '', id: '' };
        setReply('');
        setSubject('');
        setShowSubject(false);
        setShowPreview(false);
        flashSent();
      }
    } catch (err) {
      // Falha de rede chega como "Failed to fetch": a frase em inglês não
      // dizia nada. Só a sessão expirada (do callApi) passa como veio.
      const sessionExpired = err instanceof Error && err.message.startsWith('Sua sessão expirou');
      setError(
        sessionExpired
          ? (err as Error).message
          : 'A internet falhou no envio. Toque em enviar de novo: o cliente recebe uma vez só.',
      );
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
          <span style="font-size:12px;color:#78604E;">Blumenau, SC</span>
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

  return {
    conversation,
    messages,
    setMessages,
    loading,
    setLoading,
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
    setSending,
    restoredDraft: !!draft,
    sent,
    error,
    setError,
    showPreview,
    setShowPreview,
    showOptions,
    setShowOptions,
    bottomRef,
    atBottomRef,
    lastTopRef,
    scrollerRef,
    keepAtBottom,
    handleSend,
    handleKeyDown,
    previewHtml,
  };
}

export type ThreadState = ReturnType<typeof useThreadState>;
