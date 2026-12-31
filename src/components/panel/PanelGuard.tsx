'use client';

import { onIdTokenChanged } from 'firebase/auth';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { PanelReconnectingBanner } from '@/components/panel/PanelReconnecting';
import { PanelRouteSkeleton } from '@/components/panel/PanelRouteSkeleton';
import { PanelSidebarWrapper } from '@/components/panel/PanelSidebarWrapper';
import { StaffMfaGate } from '@/components/panel/StaffMfaGate';
import { useAuth } from '@/components/providers/AuthContext';
import { auth } from '@/lib/firebase/client';
import { useKeepPush } from '@/lib/hooks/useKeepPush';
import { callApi } from '@/lib/platform/callApi';
import { hasSecondFactor, usedFirebaseSecondFactor, type MfaClaims } from '@/lib/staff/staffMfa';

export function PanelGuard({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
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

  useKeepPush(secondFactor === true && !!user && user.role !== 'buyer', user?.getIdToken);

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

  const staff = !!user && (user.role === 'seller' || user.role === 'admin');
  if (!loading && staff && secondFactor === false) return <StaffMfaGate onHold={setHoldGate} />;
  const ready = !loading && staff && secondFactor === true;

  // Enquanto o login confere (no celular, uns 2 s depois do HTML), o topo,
  // a barra de baixo e o esqueleto da tela já aparecem: antes a tela ficava
  // só com o esqueleto, sem nenhum texto, até a conferência acabar.
  // Nada da loja aparece nem é lido antes disso: o menu não consulta nada
  // (selos, ordem salva e e-mail esperam o `ready`) e a tela em si só monta
  // depois. Quem não é da equipe sai pelo redirecionamento acima, como
  // antes. O servidor e as regras do banco continuam conferindo cada leitura.
  return (
    <>
      {ready && <PanelReconnectingBanner />}
      <PanelSidebarWrapper ready={ready}>
        {ready ? children : <PanelRouteSkeleton pathname={pathname} />}
      </PanelSidebarWrapper>
    </>
  );
}
