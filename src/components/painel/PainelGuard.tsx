'use client';

import { onIdTokenChanged } from 'firebase/auth';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { InicioSkeleton } from '@/components/painel/PainelAreaSkeletons';
import { StaffMfaGate } from '@/components/painel/StaffMfaGate';
import { useAuth } from '@/components/providers/AuthContext';
import { auth } from '@/lib/firebase/client';
import { callApi } from '@/lib/platform/callApi';
import { hasSecondFactor, usedFirebaseSecondFactor, type MfaClaims } from '@/lib/staff/staffMfa';

export function PainelGuard({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  // A segunda etapa vale por sessão (está no token): acompanha a troca de
  // token, que acontece ao entrar com a passkey na tela obrigatória.
  const [secondFactor, setSecondFactor] = useState<boolean | null>(null);
  // A tela da passkey pede para ficar montada enquanto comemora a entrada.
  const [holdGate, setHoldGate] = useState(false);
  // App autenticador fora do claim mfaOk (cadastrado antes da trava ou por
  // fora do painel): o servidor confere uma vez por fator e, se aprovar, o
  // token novo já traz o claim (ver lib/staff/staffTotp.ts).
  const synced = useRef(new Set<string>());
  useEffect(
    () =>
      onIdTokenChanged(auth, async u => {
        if (!u) {
          setSecondFactor(null);
          return;
        }
        const t = await u.getIdTokenResult();
        const claims = t.claims as MfaClaims;
        const factor = claims.firebase?.second_factor_identifier;
        if (!hasSecondFactor(claims) && usedFirebaseSecondFactor(claims) && factor && !synced.current.has(factor)) {
          synced.current.add(factor);
          setSecondFactor(null);
          const { data } = await callApi<{ approved: boolean }>('/api/auth/totp', {
            method: 'POST',
            body: { step: 'sync' },
          }).catch(() => ({ data: { approved: false } }));
          // O token novo dispara este efeito de novo, já com o claim.
          if (
            data.approved &&
            (await u.getIdToken(true).then(
              () => true,
              () => false,
            ))
          ) {
            return;
          }
        }
        setSecondFactor(hasSecondFactor(claims));
      }),
    [],
  );

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.push('/entrar');
      return;
    }
    if (user.role !== 'seller' && user.role !== 'admin') router.push('/');
  }, [user, loading, router]);

  // Comemorando a entrada com a passkey: a sessão troca por baixo (o token
  // novo passa por "loading"), mas a tela fica até a animação acabar.
  if (holdGate) return <StaffMfaGate onHold={setHoldGate} />;

  // onAuthStateChanged dispara loading=true não só na primeira carga, mas
  // toda vez que o Firebase revalida/reconecta a sessão (ex: voltar à aba
  // depois de alguns minutos parados), então essa tela aparece com
  // frequência, não só uma vez. Por isso usa o skeleton animado em vez de
  // texto estático: sem isso parece que o painel travou, quando na
  // verdade está só esperando o refresh do token.
  if (loading || !user || (user.role !== 'seller' && user.role !== 'admin') || secondFactor === null) {
    return (
      <div className="min-h-screen bg-warm p-5 sm:p-8">
        <InicioSkeleton />
      </div>
    );
  }

  if (!secondFactor) return <StaffMfaGate onHold={setHoldGate} />;

  return <>{children}</>;
}
