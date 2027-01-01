/**
 * Login pelo navegador, com o SDK do Firebase Auth baixado só na hora (como
 * o AuthContext faz): a tela de entrar abre sem os ~40 KB do firebase/auth
 * no caminho do primeiro desenho. preCarregar() puxa tudo quando o
 * navegador fica livre, para o toque em "Entrar" não esperar o download.
 */
import { useEffect } from 'react';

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

/**
 * O SDK baixa com a tela já desenhada, para o "Entrar" não esperar; ou
 * antes, no primeiro toque ou foco na tela (quem digita rápido).
 */
export function usePreCarregar() {
  useEffect(() => {
    const t = setTimeout(preCarregar, 1500);
    document.addEventListener('focusin', preCarregar, { once: true });
    document.addEventListener('pointerdown', preCarregar, { once: true });
    return () => {
      clearTimeout(t);
      document.removeEventListener('focusin', preCarregar);
      document.removeEventListener('pointerdown', preCarregar);
    };
  }, []);
}

/** E-mail e senha, com o segundo fator (app autenticador) se a conta pedir. */
export async function entrarComSenha(email: string, senha: string) {
  const [{ signInWithEmailAndPassword }, { auth }, { withSecondFactor }] = await carregar();
  return withSecondFactor(() => signInWithEmailAndPassword(auth, email, senha));
}

/**
 * Google em janela (o resolver vem aqui para não carregar o iframe do Google
 * em toda página).
 */
export async function entrarComGoogle() {
  const [sdk, { auth }, { withSecondFactor }] = await carregar();
  await withSecondFactor(() =>
    sdk.signInWithPopup(auth, new sdk.GoogleAuthProvider(), sdk.browserPopupRedirectResolver),
  );
}

/** A tentativa anterior ficou sem resposta: a senha já vale? Entra, se sim. */
export const jaEntra = (email: string, senha: string): Promise<boolean> =>
  entrarComSenha(email, senha).then(
    () => true,
    () => false,
  );
