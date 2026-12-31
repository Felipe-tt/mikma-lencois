'use client';
import type { IdTokenResult, User } from 'firebase/auth';
import type { ReactNode } from 'react';
import { createContext, useContext, useEffect, useState } from 'react';

import { accountToken } from '@/lib/auth/accountToken';
import { forgetLoginTicket, readLoginTicket } from '@/lib/auth/loginTicket.client';
import { marcarConta, quandoPrecisarDaConta } from '@/lib/auth/semConta.client';
import { loadFirestore } from '@/lib/firebase/lazyDb';

// O SDK do Auth baixa depois da página montar, não junto com ela: o
// cabeçalho só precisa dele para mostrar a conta, e ninguém espera por isso.
let authSdk: Promise<typeof import('firebase/auth') & { auth: import('firebase/auth').Auth }> | null = null;
function loadAuth() {
  authSdk ??= Promise.all([import('firebase/auth'), import('@/lib/firebase/client')])
    .then(([sdk, { auth }]) => ({ ...sdk, auth }))
    .catch(e => {
      authSdk = null;
      throw e;
    });
  return authSdk;
}

interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  role: 'buyer' | 'seller' | 'admin';
  isAnonymous: boolean;
  getIdToken: () => Promise<string>;
  /** Login com senha que não passou pela checagem do site: precisa entrar de novo. */
  needsRelogin: boolean;
}

// Token do convidado guardado para, se ele entrar numa conta depois, o
// servidor passar o carrinho e os pedidos dele para essa conta (o usuário
// anônimo deixa de ser o atual no momento do login).
const GUEST_TOKEN_KEY = 'mikma-guest-token';

interface AuthContextValue {
  /** Conta de verdade. Convidado (login anônimo) NÃO entra aqui: para o
   *  resto do site (menu, conta, favoritos, telas de entrar) ele continua
   *  sendo visitante. */
  user: AuthUser | null;
  /** Quem compra: a conta, ou o convidado do "comprar sem cadastro". Só
   *  carrinho, checkout e página do pedido usam. */
  buyer: AuthUser | null;
  isGuest: boolean;
  /** Abre a sessão de convidado. Falha (ex.: login anônimo desligado no
   *  Firebase) devolve false e quem chamou mostra o login normal. */
  startGuest: () => Promise<boolean>;
  loading: boolean;
  logout: () => Promise<void>;
  userData: { name: string; email: string | null } | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const STAFF_COOKIE_FLAG = 'mikma-staff-cookie';

function clearStaffCookie(force = false) {
  try {
    if (!force && !localStorage.getItem(STAFF_COOKIE_FLAG)) return;
    localStorage.removeItem(STAFF_COOKIE_FLAG);
  } catch {
    /* sem storage: apaga por garantia */
  }
  // keepalive: o pedido sobrevive se a página trocar logo em seguida.
  fetch('/api/auth/session', { method: 'DELETE', keepalive: true }).catch(() => {});
}

/**
 * Login com senha ou Google: troca o ticket que a checagem do site deixou
 * (/api/auth/login, confirmação por e-mail, cadastro, senha nova) por "este
 * login é confiável" (ver lib/auth/loginTicket.ts). Sem isso, endereço,
 * pedidos, CPF e a conta pedem para entrar de novo. Espera a resposta antes
 * de mostrar a conta: as telas leem esses dados em seguida. Pergunta uma vez
 * por sessão neste navegador; depois de confiável, guarda a marca.
 * true/false é a resposta do servidor; null, sem resposta (não acusa nada).
 */
async function trustPasswordLogin(firebaseUser: User, tokenResult: IdTokenResult): Promise<boolean | null> {
  // Nunca atrapalha o login: qualquer falha aqui só deixa o login sem a marca.
  try {
    // Só passkey e convidado (tokens do próprio site) dispensam a conferência
    // do servidor; ele decide o resto (lib/auth/loginTicket.ts).
    if (tokenResult.signInProvider === 'custom' || tokenResult.signInProvider === 'anonymous') return true;
    const authMs = Date.parse(tokenResult.authTime);
    const flag = `mikma-trust:${firebaseUser.uid}:${authMs}`;
    try {
      if (localStorage.getItem(flag)) return true;
    } catch {
      /* sem storage */
    }
    // Rede travada não segura a conta: desiste em 8 s.
    const signal =
      typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(8000) : undefined;
    // O ticket que a checagem deu a esta aba (lib/auth/loginTicket.client).
    const res = await fetch('/api/auth/trust', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenResult.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket: readLoginTicket() ?? undefined }),
      signal,
    });
    if (!res.ok) return null;
    forgetLoginTicket();
    const trusted = (await res.json().catch(() => ({}))).trusted;
    if (trusted === true) {
      try {
        localStorage.setItem(flag, '1');
      } catch {
        /* sem storage */
      }
    }
    return typeof trusted === 'boolean' ? trusted : null;
  } catch {
    return null;
  }
}

async function mapUser(firebaseUser: User): Promise<AuthUser> {
  const tokenResult = await accountToken(firebaseUser, window.location.pathname);
  const role = (tokenResult.claims.role as AuthUser['role']) ?? 'buyer';
  const trusted = await trustPasswordLogin(firebaseUser, tokenResult);

  // Seller/admin: manda o cookie que o middleware usa só pra pular a
  // manutenção quando a pessoa está logada como staff. Fire-and-forget -
  // se falhar, o pior caso é continuar mostrando a manutenção normalmente
  // (mesmo comportamento de antes de existir esse cookie), nada quebra.
  if (role === 'seller' || role === 'admin') {
    const idToken = await firebaseUser.getIdToken();
    fetch('/api/auth/session', {
      method: 'POST',
      headers: { authorization: `Bearer ${idToken}` },
    }).catch(() => {});
    try {
      localStorage.setItem(STAFF_COOKIE_FLAG, '1');
    } catch {
      /* sem storage */
    }
  } else {
    // Outra conta entrou no navegador onde havia staff: o cookie que pula a
    // manutenção (HttpOnly, 7 dias) sai junto. A marca evita uma chamada
    // por visita para quem nunca foi staff aqui.
    clearStaffCookie();
  }

  return {
    uid: firebaseUser.uid,
    email: firebaseUser.email,
    displayName: firebaseUser.displayName,
    photoURL: firebaseUser.photoURL,
    role,
    // Convidado que voltou pelo link do e-mail (api/auth/guest-access) entra
    // por custom token: o Firebase não o marca como anônimo, a marca `guest` sim.
    isAnonymous: firebaseUser.isAnonymous || tokenResult.claims.guest === true,
    getIdToken: () => firebaseUser.getIdToken(),
    needsRelogin: trusted === false,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    let unsub = () => {};
    let unsubToken = () => {};
    const ouvir = () =>
      void loadAuth()
        .then(({ auth, onAuthStateChanged, onIdTokenChanged }) => {
          if (!alive) return;
          const signIn = async (firebaseUser: User) => {
            const mapped = await mapUser(firebaseUser);
            // Convidado que entrou na conta: o carrinho dele passa para a conta
            // antes de a conta aparecer. O checkout lê o carrinho da conta na
            // hora e, vazio, mandava a pessoa de volta para /carrinho.
            if (!mapped.isAnonymous) await mergeGuestInto(firebaseUser);
            if (alive && auth.currentUser?.uid === firebaseUser.uid) setUser(mapped);
          };
          unsub = onAuthStateChanged(auth, async firebaseUser => {
            marcarConta(!!firebaseUser);
            if (firebaseUser) {
              // Visitante sem internet (ou com o token vencido e offline): o
              // Firebase não espera esta função, então um erro aqui virava
              // rejeição solta. Tenta de novo quando a conexão volta.
              await signIn(firebaseUser).catch(() => {
                window.addEventListener(
                  'online',
                  () => {
                    if (alive) signIn(firebaseUser).catch(() => {});
                  },
                  { once: true },
                );
              });
            } else {
              // Sessão encerrada por fora (expirou, outra aba saiu): cookie de staff junto.
              clearStaffCookie();
              setUser(null);
            }
            setLoading(false);
          });
          // Mantém o token do convidado em dia (o Firebase renova de hora em hora):
          // um token vencido não serviria para provar a posse no merge.
          let shown: User | null = null;
          unsubToken = onIdTokenChanged(auth, async firebaseUser => {
            // Entrou de novo na mesma conta (sessão expirada, modal de login):
            // o onAuthStateChanged não avisa, porque a conta é a mesma, mas o
            // login é outro. Confirma pelo site de novo e troca a conta da tela,
            // senão o banco recusava o login novo e a página dava "não encontrado".
            const relogin = !!firebaseUser && !!shown && firebaseUser !== shown && firebaseUser.uid === shown.uid;
            shown = firebaseUser;
            if (relogin) void signIn(firebaseUser).catch(() => {});
            if (!firebaseUser) return;
            const result = await firebaseUser.getIdTokenResult().catch(() => null);
            if (!result || (!firebaseUser.isAnonymous && result.claims.guest !== true)) return;
            try {
              localStorage.setItem(GUEST_TOKEN_KEY, result.token);
            } catch {
              /* sem storage */
            }
          });
        })
        .catch(() => {
          if (alive) setLoading(false);
        });
    const cancelar = quandoPrecisarDaConta(ouvir, () => setLoading(false));
    return () => {
      alive = false;
      cancelar();
      unsub();
      unsubToken();
    };
  }, []);

  const logout = async () => {
    const { auth, signOut } = await loadAuth();
    // Convidado que sai (computador compartilhado): esquece a sessão dele.
    if (user?.isAnonymous) {
      try {
        localStorage.removeItem(GUEST_TOKEN_KEY);
      } catch {
        /* ok */
      }
    }
    // Equipe: o aviso de pedido deixa de chegar neste navegador. Precisa do
    // login ainda ativo (o DELETE confere de quem é o token); no máximo 4s.
    if (user && (user.role === 'seller' || user.role === 'admin')) {
      const getIdToken = user.getIdToken;
      await Promise.race([
        import('@/lib/firebase/messaging.client').then(m => m.disablePush(getIdToken)).catch(() => {}),
        new Promise(r => setTimeout(r, 4000)),
      ]);
    }
    clearStaffCookie(true);
    await signOut(auth);
    setUser(null);
  };

  const startGuest = async () => {
    // Convidado nasce de quem vai pôr algo na sacola: o SDK do banco baixa
    // junto com a sessão. Um depois do outro, o primeiro "Adicionar" levava
    // quase 2 s a mais na internet lenta.
    void loadFirestore().catch(() => {});
    try {
      const { auth, signInAnonymously } = await loadAuth();
      if (auth.currentUser) return true;
      await signInAnonymously(auth);
      return true;
    } catch (err) {
      console.warn('[auth] convidado indisponível:', (err as { code?: string })?.code ?? err);
      return false;
    }
  };

  const account = user && !user.isAnonymous ? user : null;
  const userData = account ? { name: account.displayName ?? '', email: account.email } : null;

  return (
    <AuthContext.Provider
      value={{ user: account, buyer: user, isGuest: !!user?.isAnonymous, startGuest, loading, logout, userData }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// Convidado entrou numa conta: o servidor passa o carrinho e os pedidos do
// convidado para ela (prova de posse: o token do convidado). Best-effort.
async function mergeGuestInto(account: User) {
  let guestToken: string | null = null;
  try {
    guestToken = localStorage.getItem(GUEST_TOKEN_KEY);
  } catch {
    return;
  }
  if (!guestToken) return;
  try {
    const res = await fetch('/api/auth/merge-guest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await account.getIdToken()}` },
      body: JSON.stringify({ guestToken }),
      // O login espera por isto: rede travada não segura a pessoa na porta.
      signal: AbortSignal.timeout(8000),
    });
    // Só esquece o convidado com resposta definitiva (feito, ou token que
    // não vale mais). Limite, erro do servidor ou rede: tenta no próximo login.
    if (res.ok || res.status === 400 || res.status === 401) localStorage.removeItem(GUEST_TOKEN_KEY);
  } catch {
    /* fica para o próximo login; nada quebra */
  }
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
