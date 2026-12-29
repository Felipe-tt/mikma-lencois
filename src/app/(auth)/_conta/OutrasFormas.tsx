'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { navegadorInterno } from '@/lib/platform/navegadorInterno';

import { entrarComGoogle, preCarregar } from './acoes';

/**
 * Entrar com Google e com passkey, nas telas de conta. Versões só destas
 * telas (o modal de login segue com GoogleSignInButton/PasskeySignInButton):
 * aqui o SDK do Firebase e o módulo de passkey baixam sob demanda.
 */

const semInscricao = () => () => {};
const passkeyLib = () => import('@/lib/auth/passkey.client');
const erroPasskey = 'Não foi possível entrar com a digital ou o rosto. Tente de novo.';

/**
 * Passkey no preenchimento automático do campo de e-mail (autocomplete
 * "username webauthn"): escolher uma já entra, sem senha. Mesma regra do
 * usePasskeyAutofill: falha do aparelho ali não vira erro na tela.
 */
export function usePasskeyNoCampo(onError: (msg: string) => void, ligado: boolean) {
  useEffect(() => {
    if (!ligado) return;
    let vivo = true;
    let cancelar: (() => void) | null = null;
    passkeyLib().then(async lib => {
      if (!vivo) return;
      cancelar = lib.cancelPasskey;
      if (!(await lib.passkeyAutofillSupported()) || !vivo) return;
      lib.signInWithPasskey({ autofill: true }).catch(err => {
        if (vivo && !lib.passkeyCancelled(err) && !(err instanceof lib.PasskeyDeviceError)) {
          onError(lib.passkeyErrorText(err, erroPasskey));
        }
      });
    });
    return () => {
      vivo = false;
      cancelar?.();
    };
  }, [ligado, onError]);
}

const temPasskey = () => typeof window !== 'undefined' && typeof window.PublicKeyCredential === 'function';

export function BotaoPasskey({ onError }: { onError: (msg: string) => void }) {
  const suportado = useSyncExternalStore(semInscricao, temPasskey, () => false);
  const [ocupado, setOcupado] = useState(false);
  if (!suportado) return null;

  async function entrar() {
    setOcupado(true);
    onError('');
    const lib = await passkeyLib().catch(() => null);
    try {
      if (!lib) throw new Error('offline');
      await lib.signInWithPasskey();
    } catch (err) {
      if (!lib || !lib.passkeyCancelled(err)) onError(lib ? lib.passkeyErrorText(err, erroPasskey) : erroPasskey);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <button type="button" onClick={entrar} disabled={ocupado} aria-busy={ocupado} className="aut-botao aut-botao-claro">
      {ocupado ? (
        <span className="aut-espera" aria-hidden="true" />
      ) : (
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M7.5 4.8A8.5 8.5 0 0 1 20.5 12c0 1.4-.2 2.7-.6 4" />
          <path d="M3.5 9.5a8.6 8.6 0 0 1 1.6-3.1M3.4 13.5c0 2.8 1 5.3 2.7 7.2" />
          <path d="M8 12a4 4 0 0 1 8 0c0 3-.6 5.6-1.8 8" />
          <path d="M12 12c0 3.6-1 6.7-2.9 9" />
        </svg>
      )}
      <span>
        <span className="sr-only">Entrar com </span>
        <span className="inline-block first-letter:uppercase">passkey</span>
      </span>
    </button>
  );
}

const MSG_GOOGLE: Array<[RegExp, string | null]> = [
  [/popup-closed-by-user|cancelled-popup-request/, null],
  [/popup-blocked/, 'O navegador bloqueou a janela do Google. Permita pop-ups para este site e tente de novo.'],
  [/network-request-failed/, 'Sem conexão com a internet agora. Confira e tente de novo.'],
  [/account-exists-with-different-credential/, 'Este e-mail já tem conta com senha. Entre com e-mail e senha.'],
];

export function BotaoGoogle({
  onError,
  onEntrou,
}: {
  onError: (msg: string) => void;
  /** Entrou; `nova` diz se a conta nasceu agora. */
  onEntrou: (nova: boolean) => void;
}) {
  const interno = useSyncExternalStore(
    semInscricao,
    () => navegadorInterno(navigator.userAgent),
    () => false,
  );
  const [ocupado, setOcupado] = useState(false);
  const [copiado, setCopiado] = useState(false);

  if (interno) {
    // O Google não deixa entrar de dentro do Instagram, do Facebook e afins.
    return (
      <div className="aut-recado flex-col gap-1!">
        <p>Para entrar com o Google, abra esta página no Chrome ou no Safari.</p>
        <button
          type="button"
          className="aut-link self-start"
          onClick={() =>
            navigator.clipboard
              ?.writeText(window.location.href)
              .then(() => setCopiado(true))
              .catch(() => {})
          }
        >
          {copiado ? 'Link copiado' : 'Copiar o link da página'}
        </button>
      </div>
    );
  }

  async function entrar() {
    setOcupado(true);
    onError('');
    try {
      onEntrou(await entrarComGoogle());
    } catch (e: unknown) {
      const code = (e as { code?: string } | null)?.code ?? (e instanceof Error ? e.message : '');
      const hit = MSG_GOOGLE.find(([re]) => re.test(code));
      const msg = hit ? hit[1] : 'Não foi possível entrar com o Google. Tente de novo.';
      if (msg) onError(msg);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <button
      type="button"
      onClick={entrar}
      onPointerEnter={preCarregar}
      onFocus={preCarregar}
      onTouchStart={preCarregar}
      disabled={ocupado}
      aria-busy={ocupado}
      className="aut-botao aut-botao-claro"
    >
      {ocupado ? (
        <span className="aut-espera" aria-hidden="true" />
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
      {ocupado ? (
        'Abrindo o Google…'
      ) : (
        <span>
          <span className="sr-only">Continuar com o </span>Google
        </span>
      )}
    </button>
  );
}
