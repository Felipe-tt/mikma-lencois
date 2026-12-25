'use client';
import { useEffect, useState } from 'react';

import { PasskeyManager } from '@/components/auth/PasskeyManager';
import { TotpSetup } from '@/components/painel/TotpSetup';
import { auth } from '@/lib/firebase/client';
import { hasSecondFactor, type MfaClaims } from '@/lib/staff/staffMfa';

/** Segurança da conta da equipe: app autenticador (TOTP) e passkeys. */
export default function SegurancaPage() {
  const [sessionOk, setSessionOk] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    auth.currentUser?.getIdTokenResult().then(t => {
      if (alive) setSessionOk(hasSecondFactor(t.claims as MfaClaims));
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6">
        <h1 className="font-display text-2xl font-normal text-ink">Segurança da conta</h1>
        <p className="mt-1 text-[15px] text-faint sm:text-[13px]">
          Verificação em duas etapas: quem descobrir sua senha não entra no painel sem o seu celular.
        </p>
      </div>

      {sessionOk && (
        <div className="border mb-5 rounded-2xl border-emerald-200 bg-emerald-50 px-5 py-4 text-[15px] text-emerald-800 sm:text-[13px]">
          Esta sessão entrou com verificação em duas etapas.
        </div>
      )}

      <TotpSetup />

      <section className="border border-mist bg-paper mt-5 rounded-2xl p-5 sm:p-6 [&>div]:mt-0 [&>div]:border-t-0 [&>div]:pt-0">
        <PasskeyManager />
      </section>
    </div>
  );
}
