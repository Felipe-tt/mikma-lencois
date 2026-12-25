'use client';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { useEffect } from 'react';

import { readLoginTicket } from '@/lib/auth/loginTicket.client';
import { withSecondFactor } from '@/lib/auth/secondFactor';
import { auth } from '@/lib/firebase/client';

const POLL_MS = 3000;
const GIVE_UP_MS = 10 * 60 * 1000;

/**
 * Enquanto espera a pessoa clicar no link do e-mail de confirmação de login,
 * pergunta a cada 3s se ela confirmou. Quando confirma, completa o login com
 * a senha que já está em memória nesta aba (este projeto não usa
 * createCustomToken, ver reset-password/route.ts: quem autentica de fato é
 * sempre o navegador). Usado pela tela /entrar e pelo modal de login.
 */
export function useLoginChallengePoll(
  awaiting: boolean,
  email: string,
  password: string,
  setAwaiting: (v: boolean) => void,
  setExpired: (v: boolean) => void,
  setError: (msg: string) => void,
) {
  useEffect(() => {
    if (!awaiting) return;
    let cancelled = false;
    const startedAt = Date.now();

    const interval = setInterval(async () => {
      if (cancelled) return;
      if (Date.now() - startedAt > GIVE_UP_MS) {
        setExpired(true);
        setAwaiting(false);
        return;
      }
      try {
        const res = await fetch(
          `/api/auth/login-challenge-status?email=${encodeURIComponent(email)}&challenge=${encodeURIComponent(readLoginTicket() ?? '')}`,
        );
        const d = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (d.expired) {
          setExpired(true);
          setAwaiting(false);
          return;
        }
        if (d.denied) {
          setAwaiting(false);
          setError('Esta entrada foi bloqueada pelo "Não fui eu" do e-mail. Se foi você, entre de novo.');
          return;
        }
        if (d.confirmed) {
          setAwaiting(false);
          try {
            await withSecondFactor(() => signInWithEmailAndPassword(auth, email, password));
          } catch {
            setError('Confirmado, mas não foi possível concluir o login. Tente novamente.');
          }
        }
      } catch {
        // Soluço de rede num poll não derruba a espera: tenta de novo no próximo.
      }
    }, POLL_MS);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [awaiting, email, password, setAwaiting, setExpired, setError]);
}
