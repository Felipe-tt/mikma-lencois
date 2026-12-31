'use client';
import type { ReactNode } from 'react';
import { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';

import { useAuth } from './AuthContext';

type Mode = 'login' | 'signup' | 'forgot';

interface AuthModalContextValue {
  isOpen: boolean;
  mode: Mode;
  open: (mode?: Mode) => void;
  close: () => void;
  setMode: (mode: Mode) => void;
  /** Se já logado, roda `action` na hora. Senão, abre o modal e roda
   *  `action` automaticamente assim que o login/cadastro for concluído
   * , sem sair da página onde a pessoa estava. */
  requireAuth: (action: () => void, reason?: string, opts?: { allowGuest?: boolean }) => void;
  /** Por que o modal abriu (ex.: "Entre pra adicionar ao carrinho"). */
  reason: string | null;
  /** O modal aberto aceita "Continuar sem cadastro" (carrinho e compra). */
  allowGuest: boolean;
  /** Entra como convidado e segue a ação pendente. false = indisponível. */
  continueAsGuest: () => Promise<boolean>;
  /**
   * Sessão recusada pelo servidor ("Sua sessão expirou"): abre o login aqui
   * mesmo, sem sair da página, e roda `action` quando a pessoa entrar de
   * novo. Diferente de requireAuth, abre mesmo com alguém logado neste
   * aparelho (o login local ainda existe, o servidor é que não aceita mais).
   */
  reauth: (action: () => void, reason?: string) => void;
}

const AuthModalContext = createContext<AuthModalContextValue | null>(null);

export function AuthModalProvider({ children }: { children: ReactNode }) {
  const { user, buyer, startGuest } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('login');
  const [reason, setReason] = useState<string | null>(null);
  const [allowGuest, setAllowGuest] = useState(false);
  const pendingAction = useRef<(() => void) | null>(null);
  // Conta na tela quando a sessão expirou (undefined: login comum).
  const reauthFrom = useRef<typeof user | undefined>(undefined);

  const open = useCallback((m: Mode = 'login') => {
    setMode(m);
    setReason(null);
    setAllowGuest(false);
    setIsOpen(true);
  }, []);
  const close = useCallback(() => {
    setIsOpen(false);
    pendingAction.current = null;
    reauthFrom.current = undefined;
  }, []);

  // Voltar do celular troca a página atrás: o modal ficava na frente da outra,
  // com a ação do produto anterior esperando.
  useEffect(() => {
    if (!isOpen) return;
    window.addEventListener('popstate', close);
    return () => window.removeEventListener('popstate', close);
  }, [isOpen, close]);

  const requireAuth = useCallback(
    (action: () => void, why?: string, opts?: { allowGuest?: boolean }) => {
      if (user || (opts?.allowGuest && buyer)) {
        action();
        return;
      }
      pendingAction.current = action;
      reauthFrom.current = undefined;
      setMode('login');
      setReason(why ?? null);
      setAllowGuest(!!opts?.allowGuest);
      setIsOpen(true);
    },
    [user, buyer],
  );

  const continueAsGuest = useCallback(() => startGuest(), [startGuest]);

  const reauth = useCallback(
    (action: () => void, why?: string) => {
      pendingAction.current = action;
      reauthFrom.current = user;
      setMode('login');
      setReason(why ?? null);
      setAllowGuest(false);
      setIsOpen(true);
    },
    [user],
  );

  // Assim que o usuário loga (com o modal aberto e uma ação pendente),
  // executa a ação e fecha o modal, a pessoa nunca sai de onde estava.
  // Depois de uma sessão expirada, espera a conta voltar já confirmada
  // (um usuário novo no contexto), não a que estava na tela.
  useEffect(() => {
    if (!isOpen || !pendingAction.current) return;
    const from = reauthFrom.current;
    const ready = from !== undefined ? !!user && user !== from : !!(user || (allowGuest && buyer));
    if (!ready) return;
    const action = pendingAction.current;
    pendingAction.current = null;
    reauthFrom.current = undefined;
    setIsOpen(false);
    action();
  }, [user, buyer, allowGuest, isOpen]);

  return (
    <AuthModalContext.Provider
      value={{ isOpen, mode, open, close, setMode, requireAuth, reason, allowGuest, continueAsGuest, reauth }}
    >
      {children}
    </AuthModalContext.Provider>
  );
}

export function useAuthModal(): AuthModalContextValue {
  const ctx = useContext(AuthModalContext);
  if (!ctx) throw new Error('useAuthModal must be used within AuthModalProvider');
  return ctx;
}
