'use client';

import { PasskeySignInButton } from '@/components/auth/PasskeySignInButton';
import { PasswordInput } from '@/components/auth/PasswordInput';
import { GoogleSignInButton } from '@/components/ui/GoogleSignInButton';
import { IconAlert } from '@/components/ui/Icon';

// Formulário de login do modal (AuthModal).

/** Login por e-mail e senha, com chave de acesso e Google. */
export function LoginForm({
  setMode,
  finePointer,
  email,
  setEmail,
  password,
  setPassword,
  loginError,
  setLoginError,
  loginLoading,
  setForgotEmail,
  setForgotStep,
  handleLogin,
}: {
  setMode: (m: 'login' | 'signup' | 'forgot') => void;
  finePointer: boolean;
  email: string;
  setEmail: (v: string) => void;
  password: string;
  setPassword: (v: string) => void;
  loginError: string;
  setLoginError: (v: string) => void;
  loginLoading: boolean;
  setForgotEmail: (v: string) => void;
  setForgotStep: (s: 'email' | 'sent') => void;
  handleLogin: (e: React.FormEvent) => void;
}) {
  return (
    <>
      <form onSubmit={handleLogin} className="flex flex-col gap-4">
        <div>
          <label htmlFor="modal-login-email" className="label">
            E-mail
          </label>
          <input
            id="modal-login-email"
            type="email"
            required
            value={email}
            onChange={e => {
              setEmail(e.target.value);
              if (loginError) setLoginError('');
            }}
            className="input"
            placeholder="seu@email.com"
            autoComplete="email"
            spellCheck={false}
            enterKeyHint="next"
            autoFocus={finePointer}
          />
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="modal-login-senha" className="label !mb-0">
              Senha
            </label>
            <button
              type="button"
              onClick={() => {
                setForgotEmail(email);
                setForgotStep('email');
                setMode('forgot');
              }}
              className="-my-3.5 py-3.5 text-xs text-clay transition-colors hover:text-clay-d"
            >
              Esqueci minha senha
            </button>
          </div>
          <PasswordInput
            id="modal-login-senha"
            required
            value={password}
            onChange={e => {
              setPassword(e.target.value);
              if (loginError) setLoginError('');
            }}
            placeholder="Sua senha"
            autoComplete="current-password"
            enterKeyHint="go"
            aria-describedby={loginError ? 'modal-login-erro' : undefined}
          />
        </div>
        <button
          type="submit"
          disabled={loginLoading}
          className="btn-primary mt-1 flex h-12 w-full items-center justify-center gap-2 text-[13px] font-semibold tracking-wide"
        >
          {loginLoading ? (
            <>
              <span className="spinner" />
              <span>Entrando…</span>
            </>
          ) : (
            'Entrar na minha conta'
          )}
        </button>
      </form>
      {/* Erro abaixo do botão, sem empurrar os campos (ver /entrar). */}
      {loginError && (
        <div
          id="modal-login-erro"
          role="alert"
          className="border mt-4 flex animate-fade-in items-start gap-2 rounded-xl border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <IconAlert size={16} className="mt-0.5 shrink-0" />
          <span>{loginError}</span>
        </div>
      )}

      <div className="my-5 flex items-center gap-3">
        <div className="divider flex-1" />
        <span className="text-xs tracking-wider text-faint uppercase">ou</span>
        <div className="divider flex-1" />
      </div>
      <div className="flex flex-col gap-3">
        <PasskeySignInButton onError={setLoginError} />
        <GoogleSignInButton onError={setLoginError} />
      </div>
    </>
  );
}
