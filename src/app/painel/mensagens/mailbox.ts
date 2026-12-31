import { collection, query, orderBy, onSnapshot, doc, updateDoc, limit } from 'firebase/firestore';
import { useEffect, useMemo, useRef, useState } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { db } from '@/lib/firebase/db';
import { emptyGate, WAIT_FOR_SERVER } from '@/lib/firebase/snapshot.server';
import { callApi } from '@/lib/platform/callApi';
import type { Conversation } from '@/types';

import { PAGE } from './mailboxPage';

// Conversas ao vivo de 30 em 30, a aberta, apagar e o voltar do navegador.
export function useMailbox() {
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
    const gate = emptyGate(() => {
      setLoading(false);
      setLoadingMore(false);
      setLoadError(true);
    });
    const stop = onSnapshot(
      query(collection(db, 'conversations'), orderBy('lastMessageAt', 'desc'), limit(pageSize)),
      WAIT_FOR_SERVER,
      snap => {
        if (gate.holds(snap.empty, snap)) return;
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
    return () => {
      gate.stop();
      stop();
    };
  }, [pageSize]);

  // Conversa aberta por um link, fora das mais recentes: lida à parte. Antes
  // o aviso do sino levava para a tela vazia.
  const [older, setOlder] = useState<Conversation | null>(null);
  const selected = useMemo(() => {
    const listed = conversations.find(c => c.id === selectedId);
    return listed ?? (older?.id === selectedId ? older : null);
  }, [conversations, selectedId, older]);
  const outsideId = !loading && selectedId && !conversations.some(c => c.id === selectedId) ? selectedId : null;

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [readError, setReadError] = useState('');

  useEffect(() => {
    // Apagando a aberta: ela some da lista antes de a tela fechar.
    if (!outsideId || outsideId === deletingId) return;
    return onSnapshot(
      doc(db, 'conversations', outsideId),
      snap => {
        setOlder(snap.exists() ? ({ id: snap.id, ...snap.data() } as Conversation) : null);
        if (!snap.exists() && !snap.metadata.fromCache) setReadError('Essa conversa foi apagada.');
      },
      () => setReadError('Não foi possível abrir essa conversa. Verifique sua conexão.'),
    );
  }, [outsideId, deletingId]);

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

  return {
    conversations,
    setConversations,
    loading,
    setLoading,
    selectedId,
    setSelectedId,
    loadError,
    setLoadError,
    pageSize,
    setPageSize,
    hasMore,
    setHasMore,
    loadingMore,
    setLoadingMore,
    selected,
    deletingId,
    setDeletingId,
    readError,
    setReadError,
    unreadOpenId,
    deleteConversation,
    pushedRef,
    closeConversation,
    openConversation,
  };
}

export type Mailbox = ReturnType<typeof useMailbox>;
