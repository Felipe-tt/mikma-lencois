'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

import { copyText } from '@/lib/shared/clipboard';

/**
 * Estado dos botões "Copiar" com aviso ao leitor de tela. Trocar só o
 * texto do botão ("Copiado!") não é anunciado: o foco continua no botão e
 * o leitor não relê o nome. O aviso vai numa região viva separada
 * (<CopyStatus>), sempre na página, que se esvazia sozinha depois.
 *
 * Clicar de novo reinicia o tempo (sem timers acumulados) e o mesmo aviso
 * duas vezes ganha um espaço invisível no fim: o VoiceOver ignora uma
 * mensagem igual à anterior da mesma região.
 */
let lastMessage = '';

export function useCopyStatus(ms = 2000) {
  const [copied, setCopied] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  /** Copia `text`; `key` diz qual botão mostra "Copiado". Devolve se deu. */
  const copy = useCallback(
    async (text: string, key: string, msg: { ok: string; fail?: string }) => {
      const ok = await copyText(text);
      clearTimeout(timer.current);
      let next = ok ? msg.ok : (msg.fail ?? 'Não deu para copiar.');
      if (next === lastMessage) next += '\u00A0';
      lastMessage = next;
      setCopied(ok ? key : null);
      setFailed(ok ? null : key);
      setMessage(next);
      timer.current = setTimeout(() => {
        setCopied(null);
        setFailed(null);
        setMessage('');
      }, ms);
      return ok;
    },
    [ms],
  );

  return { copied, failed, message, copy };
}

/** Região viva do aviso de cópia (invisível na tela). */
export function CopyStatus({ message }: { message: string }) {
  return (
    <span role="status" className="sr-only">
      {message}
    </span>
  );
}
