import { useState } from 'react';

import { callApi } from '@/lib/platform/callApi';

/**
 * E-mail recebido sem anexo: busca de novo no Resend. Até dez/2026 a lista
 * vinha do endpoint errado e nenhum anexo era guardado.
 */
export function FetchAttachments({ convId, msgId }: { convId: string; msgId: string }) {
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
    return <span className="text-[14px] text-faint sm:text-[12px]">Este e-mail não tem anexos.</span>;
  }
  return (
    <span className="flex flex-wrap items-center gap-x-2 text-[14px] sm:text-[12px]">
      <button
        type="button"
        onClick={run}
        disabled={state === 'busy'}
        className="-my-2 min-h-12 whitespace-nowrap text-faint underline underline-offset-2 hover:text-mid disabled:opacity-60"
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
