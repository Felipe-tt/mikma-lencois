'use client';

import { useAuth } from '@/components/providers/AuthContext';
import { useAuthModal } from '@/components/providers/AuthModalContext';

/** A mensagem que a API (e o callApi) devolve quando a sessão não vale mais. */
export const isSessionExpired = (message: string | null | undefined): boolean =>
  !!message && message.startsWith('Sua sessão expirou');

/**
 * "Entrar" ao lado do aviso de sessão expirada: abre o login por cima da
 * página, sem sair dela, e o que a pessoa preencheu continua ali. Entrou,
 * `onDone` limpa o aviso para ela tocar no botão de novo. Convidado não tem
 * senha para entrar: para ele o botão não aparece.
 */
export function SessionExpiredLogin({
  message,
  onDone,
  className = '',
}: {
  message: string | null | undefined;
  onDone: () => void;
  className?: string;
}) {
  const { isGuest } = useAuth();
  const { reauth } = useAuthModal();
  if (!isSessionExpired(message) || isGuest) return null;
  return (
    <button
      type="button"
      onClick={() => reauth(onDone, 'Sua sessão expirou. Entre de novo e continue de onde parou.')}
      className={`relative inline-flex min-h-11 items-center font-semibold underline underline-offset-2 ${className}`}
    >
      Entrar
    </button>
  );
}
