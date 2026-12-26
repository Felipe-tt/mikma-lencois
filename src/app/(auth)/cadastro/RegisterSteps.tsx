'use client';
import Image from 'next/image';
import Link from 'next/link';

import { BrandLogo } from '@/components/BrandLogo';
import { GoogleSignInButton } from '@/components/ui/GoogleSignInButton';
import { IconAlert, IconArrowRight, IconCheck, IconEnvelope } from '@/components/ui/Icon';
import { focusOnMount } from '@/lib/auth/formFocus';
import { validateName, validateEmail, stripNameChars, EMAIL_MAX, NAME_MAX } from '@/lib/validation/signup';

// Partes da tela de cadastro (page.tsx): painel, progresso e as etapas 1 e 2.

export type Step = 'email' | 'awaiting' | 'password' | 'done';

// Sem role="alert": no envio o foco vai ao primeiro campo com erro, e o
// leitor de tela lê este texto pelo aria-describedby do campo. Com alert,
// cada erro era lido de novo (e todos de uma vez quando havia vários).
export function FieldError({ id, msg }: { id: string; msg?: string }) {
  if (!msg) return null;
  return (
    <p id={id} className="mt-1.5 text-xs text-red-600">
      {msg}
    </p>
  );
}

export function ErrorBox({ msg }: { msg: string }) {
  return (
    <div
      role="alert"
      className="border mb-5 flex animate-fade-in items-start gap-2.5 rounded-xl border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
    >
      <IconAlert size={16} className="mt-0.5 shrink-0" />
      <span>{msg}</span>
    </div>
  );
}

/** Etapa 1: nome e e-mail. */
export function EmailStep({
  name,
  setName,
  email,
  setEmail,
  error,
  setError,
  loading,
  fieldErrors,
  setFieldError,
  blurValidate,
  emailSuggestion,
  handleSendLink,
}: {
  name: string;
  setName: (v: string) => void;
  email: string;
  setEmail: (v: string) => void;
  error: string;
  setError: (v: string) => void;
  loading: boolean;
  fieldErrors: Record<string, string>;
  setFieldError: (field: string, msg?: string) => void;
  blurValidate: (field: string, result: { ok: boolean; error?: string }) => void;
  emailSuggestion: string | null;
  handleSendLink: (e: React.FormEvent) => void;
}) {
  return (
    <>
      <h1 className="font-display mb-1 text-[2rem] font-normal text-ink">Criar conta</h1>
      <p className="mb-8 text-[14px] text-mid">
        Já tem conta?{' '}
        <Link href="/entrar" className="font-medium text-clay hover:underline">
          Entrar
        </Link>
      </p>

      {error && <ErrorBox msg={error} />}

      <form onSubmit={handleSendLink} noValidate className="flex flex-col gap-5">
        <div>
          <label htmlFor="cad-nome" className="label">
            Seu nome completo
          </label>
          <input
            id="cad-nome"
            type="text"
            value={name}
            onChange={e => {
              setName(stripNameChars(e.target.value));
              if (fieldErrors.name) setFieldError('name');
            }}
            onBlur={() => name && blurValidate('name', validateName(name))}
            className="input text-base"
            placeholder="Maria da Silva"
            autoComplete="name"
            autoCapitalize="words"
            maxLength={NAME_MAX}
            spellCheck={false}
            enterKeyHint="next"
            aria-invalid={!!fieldErrors.name}
            aria-describedby={fieldErrors.name ? 'err-name' : undefined}
            autoFocus
          />
          <FieldError id="err-name" msg={fieldErrors.name} />
        </div>
        <div>
          <label htmlFor="cad-email" className="label">
            Seu e-mail
          </label>
          <input
            id="cad-email"
            type="email"
            value={email}
            onChange={e => {
              setEmail(e.target.value.replace(/\s/g, ''));
              if (fieldErrors.email) setFieldError('email');
            }}
            onBlur={() => email && blurValidate('email', validateEmail(email))}
            className="input text-base"
            placeholder="seu@email.com"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={EMAIL_MAX}
            enterKeyHint="send"
            aria-invalid={!!fieldErrors.email}
            aria-describedby={fieldErrors.email ? 'err-email' : undefined}
          />
          <FieldError id="err-email" msg={fieldErrors.email} />
          {!fieldErrors.email && emailSuggestion && (
            <p className="mt-1.5 text-xs text-mid">
              Você quis dizer{' '}
              <button
                type="button"
                onClick={() => setEmail(emailSuggestion)}
                className="relative font-medium text-clay underline underline-offset-2 after:absolute after:inset-x-0 after:-inset-y-3 hover:text-clay-d"
              >
                {emailSuggestion}
              </button>
              ?
            </p>
          )}
          <p className="mt-1.5 text-xs text-mid">Vamos te enviar um e-mail com um botão para confirmar.</p>
        </div>

        {/* aria-disabled em vez de disabled: o botão segura o foco enquanto
            envia (o clique repetido é ignorado em handleSendLink). */}
        <button
          type="submit"
          aria-disabled={loading || undefined}
          className="btn-primary mt-1 flex h-13 w-full items-center justify-center gap-2 text-[14px] font-semibold tracking-wide aria-disabled:cursor-wait"
        >
          {loading ? (
            <>
              <span className="spinner" /> Enviando…
            </>
          ) : (
            <>
              Continuar <IconArrowRight size={13} strokeWidth={2.5} />
            </>
          )}
        </button>
      </form>

      <div className="my-6 flex items-center gap-3">
        <div className="divider flex-1" />
        <span className="text-[13px] text-faint">ou</span>
        <div className="divider flex-1" />
      </div>
      <GoogleSignInButton onError={setError} />
    </>
  );
}

/** Etapa 2: esperando o clique no link do e-mail. */
export function AwaitingStep({
  email,
  error,
  loading,
  resent,
  resendCooldown,
  handleResend,
  onOtherEmail,
}: {
  email: string;
  error: string;
  loading: boolean;
  resent: boolean;
  resendCooldown: number;
  handleResend: () => void;
  onOtherEmail: () => void;
}) {
  return (
    <>
      <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-clay/10">
        <IconEnvelope size={30} strokeWidth={1.5} strokeLinecap="butt" strokeLinejoin="miter" className="text-clay" />
      </div>
      {/* O formulário da etapa 1 some com o foco dentro: o foco vem para o
          título, e não para o <body>. */}
      <h1
        ref={focusOnMount}
        tabIndex={-1}
        className="font-display mb-2 text-center text-[2rem] font-normal text-ink outline-none"
      >
        Veja seu e-mail
      </h1>
      <p className="mb-8 text-center text-[14px] leading-relaxed text-mid">
        Enviamos um e-mail para <strong className="text-ink">{email}</strong>. Abra-o e siga as instruções (se já
        existir uma conta com este e-mail, o e-mail vai te ajudar a entrar nela em vez de criar uma nova).
      </p>

      {error && <ErrorBox msg={error} />}

      <div className="border border-mist mb-6 rounded-2xl bg-warm px-4 py-3.5">
        <p className="text-xs leading-relaxed text-mid">
          Assim que você confirmar pelo e-mail, esta aba pode ser fechada, o link já leva direto para o próximo passo.
        </p>
      </div>

      <div className="text-center">
        <p className="mb-2 text-sm text-mid">Não recebeu o e-mail?</p>
        <button
          type="button"
          onClick={handleResend}
          // Desabilitado o botão perdia o foco ao reenviar (o contador de 60 s
          // começa no mesmo instante) e o Tab seguinte voltava ao topo.
          aria-disabled={resendCooldown > 0 || loading || undefined}
          className="tabular-nums inline-flex min-h-11 items-center px-3 text-sm font-medium text-clay transition-colors hover:underline aria-disabled:cursor-default aria-disabled:text-faint aria-disabled:no-underline"
        >
          {loading ? 'Enviando…' : resendCooldown > 0 ? `Reenviar em ${resendCooldown}s` : 'Enviar novamente'}
        </button>
        {resent && (
          <p role="status" className="mt-1 animate-fade-in text-xs text-green-700">
            E-mail reenviado.
          </p>
        )}
        <p className="mt-2 text-xs text-faint">Verifique também a caixa de spam.</p>
        <button
          type="button"
          onClick={onOtherEmail}
          className="mx-auto mt-2 flex min-h-11 items-center px-3 text-xs text-mid underline underline-offset-2 hover:text-ink"
        >
          Usar outro e-mail
        </button>
      </div>
    </>
  );
}

/** Painel da esquerda (só no computador): logo, lua e o texto. */
export function RegisterAside() {
  return (
    <div className="border-mist relative hidden w-[42%] flex-col justify-between overflow-hidden border-r bg-warm p-12 lg:flex xl:p-16">
      <Image
        src="/logo-moon-transparent.png"
        alt=""
        width={400}
        height={400}
        aria-hidden="true"
        className="pointer-events-none absolute top-[42%] left-1/2 h-auto w-[72%] max-w-[460px] -translate-x-1/2 -translate-y-1/2 object-contain opacity-[0.07] select-none dark:opacity-[0.06]"
      />
      <Link href="/" className="relative z-10">
        <BrandLogo alt="Mikma Lençóis – início" className="h-9 w-auto object-contain" />
      </Link>
      <div className="relative z-10">
        {/* Texto no pé do painel: no meio ele caía em cima da lua e
            colidia com o "Mikma" dentro dela. */}
        <p className="font-display mb-4 text-[clamp(2.2rem,3vw,3.2rem)] leading-[1.04] font-normal tracking-[-0.015em] text-ink">
          Crie sua
          <br />
          <em className="text-clay">conta.</em>
        </p>
        <p className="max-w-[30ch] text-[14px] leading-relaxed text-mid">Receba seus lençóis em até 1h em Blumenau.</p>
        <p className="mt-10 border-t border-mist-d/60 pt-6 text-[13px] text-faint">Blumenau · SC · Brasil</p>
      </div>
    </div>
  );
}

/** Indicador de progresso das 3 etapas. */
export function RegisterProgress({ stepNum }: { stepNum: number }) {
  return (
    <ol className="mb-8 flex items-center gap-2" aria-label={`Etapa ${stepNum} de 3`}>
      {[1, 2, 3].map(n => (
        <li key={n} aria-current={n === stepNum ? 'step' : undefined} className="flex flex-1 items-center gap-2">
          <div
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
              n < stepNum ? 'bg-clay text-paper' : n === stepNum ? 'bg-ink text-paper' : 'border border-mist-d text-mid'
            }`}
          >
            {n < stepNum ? <IconCheck size={12} strokeWidth={3} /> : n}
          </div>
          <p
            className={`text-[11px] whitespace-nowrap sm:text-xs ${n === stepNum ? 'font-medium text-ink' : 'text-faint'}`}
          >
            <span className="sm:hidden">{n === 1 ? 'E-mail' : n === 2 ? 'Confirmar' : 'Senha'}</span>
            <span className="hidden sm:inline">{n === 1 ? 'Seu e-mail' : n === 2 ? 'Confirmar' : 'Sua senha'}</span>
          </p>
          {n < 3 && (
            <div
              aria-hidden="true"
              className={`h-px flex-1 transition-colors duration-300 ${n < stepNum ? 'bg-clay' : 'bg-mist-d'}`}
            />
          )}
        </li>
      ))}
    </ol>
  );
}
