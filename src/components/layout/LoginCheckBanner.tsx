'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { setReturnTo } from '@/lib/auth/returnTo';

import { irComLencol } from './EntradaNoLogin';

/**
 * Login com senha que não passou pela checagem do site (ver
 * lib/auth/loginTicket.ts): endereço, pedidos, CPF e a conta ficam
 * fechados. Em vez de telas vazias, um aviso claro para entrar de novo, e a
 * pessoa volta para onde estava.
 */
export function LoginCheckBanner() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (!user?.needsRelogin) return null;

  async function relogin() {
    setBusy(true);
    setReturnTo(window.location.pathname + window.location.search);
    await logout().catch(() => {});
    irComLencol(() => router.push('/entrar'));
  }

  return (
    <div role="status" className="border-mist border-b bg-warm">
      <div className="container-shop flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
        <p className="text-[13px] text-ink">Por segurança, entre de novo na sua conta para ver seus pedidos e dados.</p>
        <button
          onClick={relogin}
          disabled={busy}
          className="inline-flex h-9 items-center rounded-full bg-ink px-4 text-[12.5px] font-medium text-paper transition-colors hover:bg-clay disabled:opacity-60"
        >
          Entrar de novo
        </button>
      </div>
    </div>
  );
}
