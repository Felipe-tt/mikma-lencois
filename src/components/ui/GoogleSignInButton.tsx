'use client';
import { GoogleAuthProvider, signInWithPopup, browserPopupRedirectResolver } from 'firebase/auth';
import { useState } from 'react';

import { withSecondFactor } from '@/lib/auth/secondFactor';
import { auth } from '@/lib/firebase/client';

interface Props {
  onError?: (msg: string) => void;
}

export function GoogleSignInButton({ onError }: Props) {
  const [loading, setLoading] = useState(false);

  async function handleClick() {
    setLoading(true);
    try {
      // O resolver vem aqui (e não no initializeAuth) pra não carregar o
      // iframe do Google em toda página.
      await withSecondFactor(() => signInWithPopup(auth, new GoogleAuthProvider(), browserPopupRedirectResolver));
    } catch (e: unknown) {
      const code = (e as { code?: string } | null)?.code ?? (e instanceof Error ? e.message : '');
      if (/popup-closed-by-user|cancelled-popup-request/.test(code)) {
        // usuário fechou, ignora
      } else if (/popup-blocked/.test(code)) {
        onError?.('O navegador bloqueou a janela do Google. Permita pop-ups para este site e tente de novo.');
      } else if (/network-request-failed/.test(code)) {
        onError?.('Erro de conexão. Verifique sua internet e tente de novo.');
      } else if (/account-exists-with-different-credential/.test(code)) {
        onError?.('Este e-mail já tem conta com senha. Entre com e-mail e senha.');
      } else {
        onError?.('Não foi possível entrar com o Google. Tente de novo.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={loading}
      className="border border-mist bg-paper flex w-full items-center justify-center gap-3 rounded-full px-4 py-3 text-sm font-medium text-ink transition-colors hover:bg-warm disabled:opacity-60"
    >
      {loading ? (
        <span className="spinner-dark h-5 w-5" />
      ) : (
        <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
          />
        </svg>
      )}
      {loading ? 'Autenticando…' : 'Continuar com Google'}
    </button>
  );
}
