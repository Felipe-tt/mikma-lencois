import { useEffect, useState } from 'react';

import { callApi } from '@/lib/platform/callApi';

/** "1 cliente esperando", "4 clientes esperando". */
export const waitingLabel = (n: number) => `${n} ${n === 1 ? 'cliente' : 'clientes'} esperando`;

/** Quantos clientes pediram "Avise-me" de cada SKU. Se falhar, a tela segue sem o número. */
export function useWaiting(uid: string | undefined): Record<string, number> {
  const [waiting, setWaiting] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    callApi<{ waiting: Record<string, number> }>('/api/painel/esperando')
      .then(({ res, data }) => {
        if (!cancelled && res.ok && data.waiting) setWaiting(data.waiting);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [uid]);
  return waiting;
}
