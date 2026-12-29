import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef } from 'react';

import { consumeReturnTo } from '@/lib/auth/returnTo';
import { sairCom } from '@/lib/auth/saida.client';

/** Volta para onde a pessoa estava, uma vez só. */
export function useSeguir() {
  const router = useRouter();
  const seguiu = useRef(false);
  // A rota pode ficar guardada e voltar: numa nova visita, segue de novo.
  useEffect(() => {
    seguiu.current = false;
  }, []);
  return useCallback(() => {
    if (seguiu.current) return;
    seguiu.current = true;
    const para = consumeReturnTo() ?? '/';
    void sairCom(() => router.push(para), true);
  }, [router]);
}
