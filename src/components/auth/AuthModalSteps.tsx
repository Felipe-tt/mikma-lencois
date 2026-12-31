'use client';
import type { Dispatch, SetStateAction } from 'react';

import { GoogleSignInButton } from '@/components/ui/GoogleSignInButton';
import { IconAlert, IconEnvelope } from '@/components/ui/Icon';
import { focusOnMount } from '@/lib/auth/formFocus';
import { validateName, validateEmail, stripNameChars, EMAIL_MAX, NAME_MAX } from '@/lib/validation/signup';

// Etapas do cadastro rápido e do "esqueci a senha" no modal de login (AuthModal).

interface FieldErrors {
  name?: string;
  email?: string;
}

/** Cadastro rápido: nome e e-mail, a senha vem pelo link. */
export function SignupForm({
  setMode,
  finePointer,
  name,
  setName,
  signupEmail,
  setSignupEmail,
  signupFieldErrors,
  setSignupFieldErrors,
  emailSuggestion,
  signupError,
  setSignupError,
  signupLoading,
  setSignupNotice,
  sendVerification,
}: {
  setMode: (m: 'login' | 'signup' | 'forgot') => void;
  finePointer: boolean;
  name: string;
  setName: (v: string) => void;
  signupEmail: string;
  setSignupEmail: (v: string) => void;
  signupFieldErrors: FieldErrors;
  setSignupFieldErrors: Dispatch<SetStateAction<FieldErrors>>;
  emailSuggestion: string | null;
  signupError: string;
  setSignupError: (v: string) => void;
  signupLoading: boolean;
  /** Região educada do modal: lê o erro que aparece ao sair do campo. */
  setSignupNotice: (v: string) => void;
  sendVerification: (e: React.FormEvent) => void;
}) {
  return (
    <>
      <h2 className="font-display mb-1 text-[1.7rem] font-normal text-ink">Criar conta</h2>
      <p className="mb-6 text-[13px] text-mid">
        Já tem conta?{' '}
        <button
          type="button"
          onClick={() => setMode('login')}
          className="font-medium text-clay transition-colors hover:text-clay-d"
        >
          Entrar
        </button>
      </p>

      {signupError && (
        <div
          role="alert"
          className="border mb-5 flex animate-fade-in items-start gap-2 rounded-xl border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <IconAlert size={16} className="mt-0.5 shrink-0" />
          <span>{signupError}</span>
        </div>
      )}

      {/* Google primeiro: entra na hora, sem ir até o e-mail confirmar. */}
      <GoogleSignInButton onError={setSignupError} />
      <p className="mt-2 text-center text-[11.5px] text-faint">Mais rápido: sem senha e sem e-mail de confirmação.</p>
      <div className="my-5 flex items-center gap-3">
        <div className="divider flex-1" />
        <span className="text-[12.5px] text-faint">ou com e-mail</span>
        <div className="divider flex-1" />
      </div>

      <form onSubmit={sendVerification} noValidate className="flex flex-col gap-4">
        <div>
          <label htmlFor="modal-signup-name" className="label">
            Seu nome completo
          </label>
          <input
            id="modal-signup-name"
            type="text"
            value={name}
            onChange={e => {
              setName(stripNameChars(e.target.value));
              setSignupFieldErrors(f => ({ ...f, name: undefined }));
            }}
            onBlur={() => {
              if (!name) return;
              const r = validateName(name);
              setSignupFieldErrors(f => ({ ...f, name: r.ok ? undefined : r.error }));
              setSignupNotice(r.ok ? '' : r.error);
            }}
            className="input"
            placeholder="Maria da Silva"
            autoComplete="name"
            autoCapitalize="words"
            maxLength={NAME_MAX}
            spellCheck={false}
            aria-invalid={!!signupFieldErrors.name}
            aria-describedby={signupFieldErrors.name ? 'modal-err-name' : undefined}
            autoFocus={finePointer}
          />
          {signupFieldErrors.name && (
            // Sem role="alert": no envio o foco vem ao campo e o erro é lido
            // pelo aria-describedby; ao sair do campo, pela região do modal.
            <p id="modal-err-name" className="mt-1.5 text-xs text-red-600">
              {signupFieldErrors.name}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="modal-signup-email" className="label">
            Seu e-mail
          </label>
          <input
            id="modal-signup-email"
            type="email"
            value={signupEmail}
            onChange={e => {
              setSignupEmail(e.target.value.replace(/\s/g, ''));
              setSignupFieldErrors(f => ({ ...f, email: undefined }));
            }}
            onBlur={() => {
              if (!signupEmail) return;
              const r = validateEmail(signupEmail);
              setSignupFieldErrors(f => ({ ...f, email: r.ok ? undefined : r.error }));
              setSignupNotice(r.ok ? '' : r.error);
            }}
            className="input"
            placeholder="seu@email.com"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={EMAIL_MAX}
            aria-invalid={!!signupFieldErrors.email}
            aria-describedby={signupFieldErrors.email ? 'modal-err-email' : undefined}
          />
          {signupFieldErrors.email && (
            <p id="modal-err-email" className="mt-1.5 text-xs text-red-600">
              {signupFieldErrors.email}
            </p>
          )}
          {!signupFieldErrors.email && emailSuggestion && (
            <p className="mt-1.5 text-xs text-mid">
              Você quis dizer{' '}
              <button
                type="button"
                onClick={() => setSignupEmail(emailSuggestion)}
                className="font-medium text-clay underline underline-offset-2"
              >
                {emailSuggestion}
              </button>
              ?
            </p>
          )}
          <p className="mt-1.5 text-xs text-mid">Vamos te enviar um e-mail com um botão para confirmar.</p>
        </div>
        <button
          type="submit"
          aria-disabled={signupLoading || undefined}
          className="btn-primary mt-1 flex h-12 w-full items-center justify-center gap-2 text-[13px] font-semibold tracking-wide aria-disabled:cursor-wait"
        >
          {signupLoading ? (
            <>
              <span className="spinner" /> Enviando…
            </>
          ) : (
            'Continuar'
          )}
        </button>
      </form>
    </>
  );
}

/** Esperando o clique no link do cadastro. */
export function SignupAwaiting({
  signupEmail,
  setSignupStep,
  signupError,
  setSignupError,
  signupLoading,
  resendCooldown,
  hasPendingPurchase,
  handleResend,
}: {
  signupEmail: string;
  setSignupStep: (s: 'form' | 'awaiting') => void;
  signupError: string;
  setSignupError: (v: string) => void;
  signupLoading: boolean;
  resendCooldown: number;
  hasPendingPurchase: boolean;
  handleResend: () => void;
}) {
  return (
    <>
      <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-clay/10">
        <IconEnvelope size={26} strokeWidth={1.5} strokeLinecap="butt" strokeLinejoin="miter" className="text-clay" />
      </div>
      {/* O formulário some com o foco dentro: o foco vem para o título, e
          não para o <body> (fora do modal). */}
      <h2
        ref={focusOnMount}
        tabIndex={-1}
        className="font-display mb-2 text-center text-[1.5rem] font-normal text-ink outline-none"
      >
        Veja seu e-mail
      </h2>
      <p className="mb-5 text-center text-[13px] leading-relaxed text-mid">
        Enviamos um link para <strong className="text-ink">{signupEmail}</strong>. Abra o e-mail e clique no botão{' '}
        <strong className="text-ink">&ldquo;Confirmar meu e-mail&rdquo;</strong>. Você volta para cá exatamente de onde
        saiu.
      </p>
      {hasPendingPurchase && (
        <p className="mb-5 rounded-2xl bg-clay/10 px-4 py-3 text-center text-[13px] leading-snug font-medium text-clay">
          Assim que você confirmar o e-mail, o produto entra no carrinho.
        </p>
      )}

      {signupError && (
        <div
          role="alert"
          className="border mb-5 animate-fade-in rounded-xl border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {signupError}
        </div>
      )}

      <div className="text-center">
        <p className="mb-2 text-sm text-mid">Não recebeu o e-mail?</p>
        <button
          type="button"
          onClick={handleResend}
          // aria-disabled: desabilitado ele perdia o foco no clique.
          aria-disabled={resendCooldown > 0 || signupLoading || undefined}
          className="tabular-nums inline-flex min-h-11 items-center px-3 text-sm font-medium text-clay transition-colors hover:underline aria-disabled:cursor-default aria-disabled:text-faint aria-disabled:no-underline"
        >
          {signupLoading ? 'Enviando…' : resendCooldown > 0 ? `Reenviar em ${resendCooldown}s` : 'Enviar novamente'}
        </button>
        <p className="mt-2 text-xs text-faint">Verifique também a caixa de spam.</p>
        <button
          type="button"
          onClick={() => {
            setSignupStep('form');
            setSignupError('');
          }}
          className="mx-auto mt-2 flex min-h-11 items-center px-3 text-xs text-mid underline underline-offset-2 hover:text-ink"
        >
          Usar outro e-mail
        </button>
      </div>
    </>
  );
}

/** Esqueci a senha: pede o e-mail. */
export function ForgotForm({
  setMode,
  finePointer,
  forgotEmail,
  setForgotEmail,
  forgotLoading,
  forgotError,
  sendForgotLink,
}: {
  setMode: (m: 'login' | 'signup' | 'forgot') => void;
  finePointer: boolean;
  forgotEmail: string;
  setForgotEmail: (v: string) => void;
  forgotLoading: boolean;
  forgotError: string;
  sendForgotLink: (e?: React.FormEvent) => void;
}) {
  return (
    <>
      <h2 className="font-display mb-1 text-[1.5rem] font-normal text-ink">Esqueceu a senha?</h2>
      <p className="mb-6 text-[13px] leading-relaxed text-mid">
        Informe seu e-mail e enviaremos um link com um botão para criar uma nova senha.
      </p>
      <form onSubmit={sendForgotLink} className="flex flex-col gap-4">
        <div>
          <label htmlFor="modal-forgot-email" className="label">
            Seu e-mail
          </label>
          <input
            id="modal-forgot-email"
            type="email"
            required
            value={forgotEmail}
            onChange={e => setForgotEmail(e.target.value)}
            className="input"
            placeholder="seu@email.com"
            autoComplete="email"
            spellCheck={false}
            enterKeyHint="send"
            autoFocus={finePointer}
          />
        </div>
        {forgotError && (
          <p role="alert" className="text-[12.5px] text-red-600">
            {forgotError}
          </p>
        )}
        <button
          type="submit"
          aria-disabled={forgotLoading || undefined}
          className="btn-primary mt-1 flex h-12 w-full items-center justify-center gap-2 text-[13px] font-semibold tracking-wide aria-disabled:cursor-wait"
        >
          {forgotLoading ? (
            <>
              <span className="spinner" /> Enviando…
            </>
          ) : (
            'Enviar link'
          )}
        </button>
      </form>
      <button
        type="button"
        onClick={() => setMode('login')}
        className="mx-auto mt-3 flex min-h-11 items-center px-3 text-xs text-mid underline underline-offset-2 hover:text-ink"
      >
        Voltar para o login
      </button>
    </>
  );
}

/** Esqueci a senha: link enviado. */
export function ForgotSent({
  setMode,
  forgotEmail,
  forgotLoading,
  forgotError,
  forgotResendCooldown,
  forgotResent,
  handleForgotResend,
}: {
  setMode: (m: 'login' | 'signup' | 'forgot') => void;
  forgotEmail: string;
  forgotLoading: boolean;
  forgotError: string;
  forgotResendCooldown: number;
  forgotResent: boolean;
  handleForgotResend: () => void;
}) {
  return (
    <>
      <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-clay/10">
        <IconEnvelope size={26} strokeWidth={1.5} strokeLinecap="butt" strokeLinejoin="miter" className="text-clay" />
      </div>
      <h2
        ref={focusOnMount}
        tabIndex={-1}
        className="font-display mb-2 text-[1.5rem] font-normal text-ink outline-none"
      >
        Veja seu e-mail
      </h2>
      <p className="mb-6 text-[13px] leading-relaxed text-mid">
        Se este e-mail estiver cadastrado, enviamos um link para{' '}
        <strong className="break-all text-ink">{forgotEmail}</strong>. Clique no botão{' '}
        <strong className="text-ink">&ldquo;Criar nova senha&rdquo;</strong> no e-mail para continuar.
      </p>
      <div className="text-center">
        <p className="text-xs text-faint">Não recebeu? Verifique o spam.</p>
        <button
          type="button"
          onClick={handleForgotResend}
          aria-disabled={forgotResendCooldown > 0 || forgotLoading || undefined}
          className="tabular-nums inline-flex min-h-11 items-center px-3 text-sm font-medium text-clay transition-colors hover:underline aria-disabled:cursor-default aria-disabled:text-faint aria-disabled:no-underline"
        >
          {forgotLoading
            ? 'Enviando…'
            : forgotResendCooldown > 0
              ? `Reenviar em ${forgotResendCooldown}s`
              : 'Reenviar link'}
        </button>
        {forgotError && (
          <p role="alert" className="text-[12.5px] text-red-600">
            {forgotError}
          </p>
        )}
        {forgotResent && (
          <p role="status" className="animate-fade-in text-xs text-green-700">
            E-mail reenviado.
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => setMode('login')}
        className="mx-auto mt-3 flex min-h-11 items-center px-3 text-xs text-mid underline underline-offset-2 hover:text-ink"
      >
        Voltar para o login
      </button>
    </>
  );
}
