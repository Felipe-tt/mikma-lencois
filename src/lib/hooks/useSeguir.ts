import { useRouter } from 'next/navigation';
import { useCallback, useRef } from 'react';

import { consumeReturnTo } from '@/lib/auth/returnTo';

/** Volta para onde a pessoa estava, uma vez só. */
export function useSeguir() {
  const router = useRouter();
  const seguiu = useRef(false);
  return useCallback(() => {
    if (seguiu.current) return;
    seguiu.current = true;
    router.push(consumeReturnTo() ?? '/');
  }, [router]);
}
