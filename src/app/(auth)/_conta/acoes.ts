/**
 * Login pelo navegador, com o SDK do Firebase Auth baixado só na hora (como
 * o AuthContext faz): a tela de entrar abre sem os ~40 KB do firebase/auth
 * no caminho do primeiro desenho. preCarregar() puxa tudo quando o
 * navegador fica livre, para o toque em "Entrar" não esperar o download.
 */
let sdk: Promise<
  [typeof import('firebase/auth'), typeof import('@/lib/firebase/client'), typeof import('@/lib/auth/secondFactor')]
> | null = null;

function carregar() {
  sdk ??= Promise.all([
    import('firebase/auth'),
    import('@/lib/firebase/client'),
    import('@/lib/auth/secondFactor'),
  ]).catch(e => {
    sdk = null;
    throw e;
  });
  return sdk;
}

export function preCarregar() {
  carregar().catch(() => {});
}

/** E-mail e senha, com o segundo fator (app autenticador) se a conta pedir. */
export async function entrarComSenha(email: string, senha: string) {
  const [{ signInWithEmailAndPassword }, { auth }, { withSecondFactor }] = await carregar();
  return withSecondFactor(() => signInWithEmailAndPassword(auth, email, senha));
}

/** Google em janela (o resolver vem aqui para não carregar o iframe do Google em toda página). */
export async function entrarComGoogle() {
  const [{ GoogleAuthProvider, signInWithPopup, browserPopupRedirectResolver }, { auth }, { withSecondFactor }] =
    await carregar();
  return withSecondFactor(() => signInWithPopup(auth, new GoogleAuthProvider(), browserPopupRedirectResolver));
}

/** Data de criação da conta aberta agora (vai na etiqueta do fim: "Cliente desde ..."). */
export async function contaCriadaEm(): Promise<Date | null> {
  const [, { auth }] = await carregar();
  const t = auth.currentUser?.metadata.creationTime;
  const d = t ? new Date(t) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}
