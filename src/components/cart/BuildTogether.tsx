'use client';
import { doc, runTransaction, updateDoc } from 'firebase/firestore';
import { useEffect, useRef, useState } from 'react';

import { ChatBox, OnlineStack, useTabBadge } from '@/components/cart/BuildUi';
import { IconCheck } from '@/components/ui/Icon';
import { CHAT_MAX, CHECKOUT_LOCK_KEY, VIEWER_TTL_MS } from '@/lib/cart/constants';
import { db } from '@/lib/firebase/db';
import { useFlash } from '@/lib/hooks/useFlash';
import { callApi } from '@/lib/platform/callApi';
import { readSession, writeSession } from '@/lib/platform/safeStorage';
import { copyText } from '@/lib/shared/clipboard';
import { formatDate } from '@/lib/utils/format';
import type { Cart } from '@/types';

/**
 * "Montar junto": link secreto pra outras pessoas mexerem neste carrinho
 * ao vivo (ver src/lib/cart/sharedCart.ts). Discreto: um link de texto que abre
 * o painel com o endereço, copiar/compartilhar e desligar.
 */
export function BuildTogether({
  cart,
  user,
}: {
  cart: Cart | null;
  user: { uid: string; getIdToken(): Promise<string> };
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, flashCopied] = useFlash(2000);
  const [copyFailed, setCopyFailed] = useState(false);
  // Abriu, criou ou desligou: o bloco inteiro troca e o botão tocado some.
  // O foco vai para o que entrou no lugar.
  const headRef = useRef<HTMLHeadingElement>(null);
  const focusNext = useRef<'link' | 'criar' | null>(null);
  const createRef = useRef<HTMLButtonElement>(null);
  const [openedAt] = useState(() => Date.now());
  const share = cart?.share;
  const active = !!share && !share.paidAt && share.expiresAt.toMillis() > openedAt;
  useEffect(() => {
    // Marcado antes da chamada: o carrinho pode mudar antes da resposta dela.
    const el = active ? headRef.current : createRef.current;
    if (focusNext.current !== (active ? 'link' : 'criar') || !el) return;
    focusNext.current = null;
    el.focus();
  }, [open, active]);
  const url = active ? `${window.location.origin}/montar/${share.token}` : '';

  // Aviso discreto quando alguém mexe pelo link ("Ana adicionou ...").
  const edit = share?.lastEdit;
  const [hiddenAt, setHiddenAt] = useState(0);
  const notice = edit && edit.at > openedAt && edit.at !== hiddenAt ? `${edit.by} ${edit.text}` : '';
  useEffect(() => {
    if (!edit) return;
    const t = setTimeout(() => setHiddenAt(edit.at), 5000);
    return () => clearTimeout(t);
  }, [edit]);

  // Enquanto o link está ligado, avisa que o dono está com o carrinho
  // aberto e atualiza o "há 2 min" das mudanças.
  const [now, setNow] = useState(openedAt);
  useEffect(() => {
    if (!active) return;
    const ping = () => {
      setNow(Date.now());
      if (document.visibilityState !== 'visible') return;
      callApi('/api/cart/share', { method: 'PUT' }).catch(() => {});
    };
    ping();
    const t = setInterval(ping, 45_000);
    return () => clearInterval(t);
  }, [active, user]);
  const online = Object.entries(share?.viewers ?? {})
    .filter(([id, v]) => id !== 'owner' && now - v.at < VIEWER_TTL_MS)
    .map(([, v]) => v);
  const log = share?.log ?? [];

  // Voltou do checkout para o carrinho: destrava para quem tem o link. Só se
  // a trava é desta aba: o carrinho aberto no computador destravava a compra
  // que a mesma pessoa pagava no celular. A trava vence sozinha.
  const locked = !!share?.lockedUntil;
  useEffect(() => {
    if (!locked || !readSession(CHECKOUT_LOCK_KEY)) return;
    writeSession(CHECKOUT_LOCK_KEY, '');
    updateDoc(doc(db, 'carts', user.uid), { 'share.lockedUntil': null }).catch(() => {});
  }, [locked, user.uid]);

  // Recado do dono: escreve direto no próprio carrinho (a regra deixa).
  // Numa transação: quem tem o link pode mandar recado no mesmo instante, e
  // gravar a lista da tela apagaria o dele.
  const me = share?.ownerName || 'Dono';
  useTabBadge(active ? [...log, ...(share?.chat ?? [])] : [], me);
  async function sendMsg(text: string): Promise<true | string> {
    try {
      const msg = { by: me, text: text.slice(0, 200), at: Date.now() };
      const ref = doc(db, 'carts', user.uid);
      await runTransaction(db, async tx => {
        const chat = ((await tx.get(ref)).data() as Cart | undefined)?.share?.chat ?? [];
        tx.update(ref, { 'share.chat': [...chat, msg].slice(-CHAT_MAX) });
      });
      return true;
    } catch {
      return 'Não deu para enviar. Tente de novo.';
    }
  }

  async function call(method: 'POST' | 'DELETE' | 'PATCH') {
    setBusy(true);
    setError('');
    let ok = false;
    if (method !== 'PATCH') {
      focusNext.current = method === 'POST' ? 'link' : 'criar';
      setOpen(true);
    }
    try {
      const { res, data } = await callApi('/api/cart/share', { method });
      if (!res.ok) setError(data.error ?? 'Não deu certo. Tente de novo.');
      else ok = true;
    } catch {
      setError('Sem conexão. Tente de novo.');
    } finally {
      if (!ok) focusNext.current = null;
      setBusy(false);
    }
  }

  // Antes dizia "Link copiado" mesmo quando o navegador não deixava copiar
  // (comum dentro do Instagram e do WhatsApp).
  async function shareLink() {
    const ok = await copyText(url);
    setCopyFailed(!ok);
    if (ok) flashCopied();
  }

  // Os recados só aparecem depois que alguém entrou pelo link. Antes disso
  // é só o link, discreto.
  const othersLog = log.filter(e => e.by !== me);
  const chat = share?.chat ?? [];
  const joined = !!share?.joinedAt || othersLog.length > 0 || chat.some(m => m.by !== me);
  const eyebrow = 'font-sans text-[15px] font-semibold text-ink';

  if (active) {
    return (
      <section
        aria-labelledby="montar-junto-titulo"
        className="border border-mist mt-6 overflow-hidden rounded-2xl bg-warm/30 text-left"
      >
        <div className="border-mist flex items-center justify-between gap-3 border-b px-5 py-4">
          <h2 ref={headRef} id="montar-junto-titulo" tabIndex={-1} className={`${eyebrow} outline-none`}>
            Montar junto
          </h2>
          <OnlineStack people={online} />
        </div>
        <div className="px-5 py-4">
          <p className="text-[13px] leading-relaxed text-mid">
            {!joined
              ? 'Link ligado. Mande para quem vai escolher com você.'
              : online.length === 0
                ? 'Ninguém está no link agora.'
                : online.length === 1
                  ? `${online[0].name} está montando com você.`
                  : `${online.length} pessoas montando com você.`}
          </p>
          <p role="status" className="text-[12px] text-clay empty:hidden">
            {notice}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`Me ajuda a montar meu pedido na Mikma? ${url}`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-11 items-center gap-2 rounded-full bg-[#1f7a4d] px-4 text-[13px] font-semibold text-white transition-opacity hover:opacity-90"
            >
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2a10 10 0 00-8.6 15.1L2 22l5-1.3A10 10 0 1012 2zm0 18.2a8.2 8.2 0 01-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1112 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.5.1a6.7 6.7 0 01-2-1.2 7.4 7.4 0 01-1.4-1.7c-.1-.2 0-.4.1-.5l.4-.4.2-.4v-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 00-.7.3 3 3 0 00-.9 2.2 5.2 5.2 0 001.1 2.7 11.8 11.8 0 004.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 001.8-1.2 2.2 2.2 0 00.1-1.3c0-.1-.2-.2-.4-.3z" />
              </svg>
              WhatsApp
            </a>
            <button
              type="button"
              onClick={shareLink}
              className={`border inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold transition-[background-color,border-color,color,scale] duration-150 active:scale-[0.97] ${copied ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-mist bg-paper text-ink hover:border-ink'}`}
            >
              {copied && <IconCheck size={13} strokeWidth={3} strokeLinejoin="miter" />}
              {copied ? 'Link copiado' : 'Copiar link'}
            </button>
            <span role="status" className="sr-only">
              {copied ? 'Link copiado' : ''}
            </span>
          </div>
          {copyFailed && (
            <p role="status" className="mt-2 animate-fade-in text-[12px] text-mid">
              O navegador não deixou copiar. Copie o endereço:{' '}
              <span className="font-medium break-all text-ink select-all">{url}</span>
            </p>
          )}
          <p className="mt-3 text-[11px] text-faint">
            Vale até {formatDate(share!.expiresAt.toMillis())} ·{' '}
            {share!.expiresAt.toMillis() - openedAt < 3 * 86_400_000 && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => call('PATCH')}
                  className="relative font-semibold text-clay underline underline-offset-2 after:absolute after:-inset-x-2 after:-inset-y-3.5 disabled:opacity-40"
                >
                  renovar por mais 7 dias
                </button>
                {' · '}
              </>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => call('DELETE')}
              className="relative underline underline-offset-2 after:absolute after:-inset-x-2 after:-inset-y-3.5 hover:text-ink disabled:opacity-40"
            >
              desligar link
            </button>
          </p>
          {error && (
            <p role="alert" className="mt-2 text-[12px] text-red-700">
              {error}
            </p>
          )}
        </div>

        {joined && (
          <div className="border-mist border-t px-5 py-4">
            <h3 className={`${eyebrow} mb-3`}>Recados</h3>
            <ChatBox id="carrinho-recados" messages={chat} now={now} me={me} onSend={sendMsg} />
          </div>
        )}
      </section>
    );
  }

  return (
    <div className="mt-6 text-center">
      {!open ? (
        <button
          type="button"
          onClick={() => {
            focusNext.current = 'criar';
            setOpen(true);
          }}
          className="-my-3.5 inline-block py-3.5 text-xs text-faint transition-colors hover:text-clay"
        >
          Montar junto com alguém
        </button>
      ) : (
        <div className="border border-mist mt-2 animate-fade-in rounded-2xl bg-warm/30 p-5 text-left">
          <h2 className="font-sans text-[15px] font-semibold text-ink">Montar junto</h2>
          <p className="mt-2 text-[13px] leading-relaxed text-mid">
            Gere um link e mande pra quem vai escolher com você: a pessoa vê este carrinho e pode adicionar, tirar,
            trocar fronhas e mandar recados em tempo real. Só você finaliza a compra.
          </p>
          {error && (
            <p role="alert" className="mt-2 text-[12px] text-red-700">
              {error}
            </p>
          )}
          <button
            ref={createRef}
            type="button"
            disabled={busy}
            onClick={() => call('POST')}
            className="mt-3 h-11 rounded-full bg-ink px-5 text-[13px] font-semibold text-paper transition-colors hover:bg-clay disabled:opacity-40"
          >
            {busy ? 'Criando…' : 'Criar link'}
          </button>
        </div>
      )}
    </div>
  );
}
