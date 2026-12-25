'use client';
import { signInWithEmailAndPassword } from 'firebase/auth';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, useEffect, Suspense } from 'react';

import { AuthStatusIcon } from '@/components/auth/AuthStatusIcon';
import { PasswordStrength } from '@/components/auth/PasswordStrength';
import { BrandLogo } from '@/components/BrandLogo';
import { useAuth } from '@/components/providers/AuthContext';
import { GoogleSignInButton } from '@/components/ui/GoogleSignInButton';
import { IconAlert } from '@/components/ui/Icon';
import { rememberLoginTicket } from '@/lib/auth/loginTicket.client';
import { consumeReturnTo } from '@/lib/auth/returnTo';
import { withSecondFactor } from '@/lib/auth/secondFactor';
import { auth } from '@/lib/firebase/client';
import { useFlash } from '@/lib/hooks/useFlash';
import { getRecaptchaToken } from '@/lib/platform/recaptcha.client';
import { userMessage } from '@/lib/platform/userMessage';
import { maskInput } from '@/lib/shared/maskInput';
import { maskPhone, maskCpf } from '@/lib/shared/masks';
import { checkPassword, PASSWORD_MAX } from '@/lib/validation/password';
import {
  validateName,
  validateEmail,
  validatePhone,
  validateCpf,
  stripNameChars,
  suggestEmailFix,
  normalizeEmail,
  EMAIL_MAX,
  NAME_MAX,
} from '@/lib/validation/signup';

type Step = 'email' | 'awaiting' | 'password' | 'done';

function FieldError({ id, msg }: { id: string; msg?: string }) {
  if (!msg) return null;
  return (
    <p id={id} role="alert" className="mt-1.5 text-xs text-red-600">
      {msg}
    </p>
  );
}

function ErrorBox({ msg }: { msg: string }) {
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

function RegisterContent() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();

  // Se a pessoa chegou aqui pelo botão do e-mail de confirmação
  // (/confirmar-email já validou o token), pula direto para a etapa de senha.
  const resumeEmail = params.get('email');
  const resumeStep = params.get('step');
  // O servidor confere o token do link de novo ao criar a conta.
  const resumeToken = params.get('token') ?? '';

  const [step, setStep] = useState<Step>(resumeStep === 'password' && resumeEmail ? 'password' : 'email');
  const [name, setName] = useState('');
  const [email, setEmail] = useState(resumeEmail ?? '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [phone, setPhone] = useState('');
  const [cpf, setCpf] = useState('');
  const [lgpd, setLgpd] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const emailSuggestion = suggestEmailFix(email);

  function setFieldError(field: string, msg?: string) {
    setFieldErrors(prev => {
      const next = { ...prev };
      if (msg) next[field] = msg;
      else delete next[field];
      return next;
    });
  }
  function blurValidate(field: string, result: { ok: boolean; error?: string }) {
    setFieldError(field, result.ok ? undefined : result.error);
  }
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resent, flashResent, clearResent] = useFlash(4000);

  // Só redireciona automaticamente fora do fluxo de senha (ex: login via
  // Google direto na etapa 1). O step 'done' cuida do próprio redirect
  // com um delay pra mostrar a telinha de sucesso antes de sair.
  useEffect(() => {
    if (user && step !== 'password' && step !== 'done') router.push(consumeReturnTo() ?? '/');
  }, [user, step, router]);

  // Countdown para reenvio
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  function normalizedName() {
    const r = validateName(name);
    return r.ok ? r.value : name.trim();
  }

  // ── Step 1: envia link de confirmação por e-mail ─────────────────────────
  async function handleSendLink(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const nameRes = validateName(name);
    const emailRes = validateEmail(email);
    const errs: Record<string, string> = {};
    if (!nameRes.ok) errs.name = nameRes.error;
    if (!emailRes.ok) errs.email = emailRes.error;
    setFieldErrors(errs);
    if (!nameRes.ok || !emailRes.ok) return;

    setLoading(true);
    try {
      await sendVerification();
      setStep('awaiting');
      setResendCooldown(60);
    } catch (err: unknown) {
      setError(userMessage(err, 'Erro ao enviar. Tente novamente.'));
    } finally {
      setLoading(false);
    }
  }

  // Manda (ou reenvia) o e-mail com o link de confirmação.
  async function sendVerification() {
    const recaptchaToken = await getRecaptchaToken('send_verification');
    const res = await fetch('/api/auth/send-verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: normalizedName(), email: normalizeEmail(email), recaptchaToken }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error);
  }

  async function handleResend() {
    if (resendCooldown > 0) return;
    setLoading(true);
    setError('');
    clearResent();
    try {
      await sendVerification();
      setResendCooldown(60);
      flashResent();
    } catch (err: unknown) {
      setError(userMessage(err, 'Erro ao reenviar.'));
    } finally {
      setLoading(false);
    }
  }

  // ── Step 3: cria conta ───────────────────────────────────────────────────
  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError('');
    // Desabilita o botão já durante a checagem da senha (carrega o zxcvbn e
    // consulta o HIBP pela rede): antes um duplo clique nesse intervalo
    // mandava dois cadastros e um deles voltava "e-mail já cadastrado".
    setLoading(true);
    let passRes: Awaited<ReturnType<typeof checkPassword>>;
    try {
      passRes = await checkPassword(password, { email });
    } catch {
      setLoading(false);
      setError('Não foi possível verificar a senha agora. Tente de novo.');
      return;
    }
    const phoneRes = validatePhone(phone);
    const cpfRes = validateCpf(cpf);
    const errs: Record<string, string> = {};
    if (!passRes.ok) errs.password = passRes.error ?? 'Senha inválida.';
    if (password !== confirm) errs.confirm = 'As senhas não são iguais.';
    if (!phoneRes.ok) errs.phone = phoneRes.error;
    if (!cpfRes.ok) errs.cpf = cpfRes.error;
    if (!lgpd) errs.lgpd = 'Aceite os termos para continuar.';
    setFieldErrors(errs);
    if (Object.keys(errs).length) {
      if (errs.phone || errs.cpf) {
        const el = document.getElementById('optional-data') as HTMLDetailsElement | null;
        if (el) el.open = true;
      }
      setLoading(false);
      return;
    }

    try {
      const recaptchaToken = await getRecaptchaToken('register');
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: normalizeEmail(email),
          password,
          phone: phoneRes.ok ? phoneRes.value || undefined : undefined,
          cpf: cpfRes.ok ? cpfRes.value || undefined : undefined,
          token: resumeToken,
          recaptchaToken,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error);
      rememberLoginTicket(d.ticket);
      await withSecondFactor(() => signInWithEmailAndPassword(auth, normalizeEmail(email), password));
      setStep('done');
      setTimeout(() => router.push(consumeReturnTo() ?? '/'), 2000);
    } catch (err: unknown) {
      setError(userMessage(err, 'Erro ao criar conta.'));
    } finally {
      setLoading(false);
    }
  }

  // ── Layout wrapper ───────────────────────────────────────────────────────
  const stepNum = step === 'email' ? 1 : step === 'awaiting' ? 2 : step === 'password' ? 3 : 3;

  return (
    <div className="bg-paper flex min-h-screen">
      {/* Painel esquerdo */}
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
          <p className="max-w-[30ch] text-[14px] leading-relaxed text-mid">
            Receba seus lençóis em até 1h em Blumenau.
          </p>
          <p className="mt-10 border-t border-mist-d/60 pt-6 text-[11px] tracking-[0.2em] text-faint uppercase">
            Blumenau · SC · Brasil
          </p>
        </div>
      </div>

      {/* Formulário */}
      <div className="flex min-h-screen flex-1 flex-col justify-center overflow-y-auto p-6 sm:p-12">
        <div className="mx-auto w-full max-w-[400px] py-10">
          <Link href="/" className="mb-8 flex lg:hidden">
            <BrandLogo alt="Mikma Lençóis – início" className="h-8 w-auto object-contain" />
          </Link>

          {/* Indicador de progresso */}
          {step !== 'done' && (
            <ol className="mb-8 flex items-center gap-2" aria-label={`Etapa ${stepNum} de 3`}>
              {[1, 2, 3].map(n => (
                <li
                  key={n}
                  aria-current={n === stepNum ? 'step' : undefined}
                  className="flex flex-1 items-center gap-2"
                >
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                      n < stepNum
                        ? 'bg-clay text-paper'
                        : n === stepNum
                          ? 'bg-ink text-paper'
                          : 'border border-mist-d text-mid'
                    }`}
                  >
                    {n < stepNum ? (
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    ) : (
                      n
                    )}
                  </div>
                  <p
                    className={`text-[11px] whitespace-nowrap sm:text-xs ${n === stepNum ? 'font-medium text-ink' : 'text-faint'}`}
                  >
                    <span className="sm:hidden">{n === 1 ? 'E-mail' : n === 2 ? 'Confirmar' : 'Senha'}</span>
                    <span className="hidden sm:inline">
                      {n === 1 ? 'Seu e-mail' : n === 2 ? 'Confirmar' : 'Sua senha'}
                    </span>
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
          )}

          {/* Cada etapa entra com um fade curto (só opacidade): antes a troca
              era seca e parecia que a página tinha recarregado. */}
          <div key={step} className="animate-fade-in">
            {/* ── ETAPA 1: nome + e-mail ── */}
            {step === 'email' && (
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

                  <button
                    type="submit"
                    disabled={loading}
                    className="btn-primary mt-1 flex h-13 w-full items-center justify-center gap-2 text-[14px] font-semibold tracking-wide"
                  >
                    {loading ? (
                      <>
                        <span className="spinner" /> Enviando…
                      </>
                    ) : (
                      <>
                        Continuar{' '}
                        <svg
                          aria-hidden="true"
                          width="13"
                          height="13"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      </>
                    )}
                  </button>
                </form>

                <div className="my-6 flex items-center gap-3">
                  <div className="divider flex-1" />
                  <span className="text-xs tracking-wider text-faint uppercase">ou</span>
                  <div className="divider flex-1" />
                </div>
                <GoogleSignInButton onError={setError} />
              </>
            )}

            {/* ── ETAPA 2: aguardando clique no e-mail ── */}
            {step === 'awaiting' && (
              <>
                <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-clay/10">
                  <svg
                    aria-hidden="true"
                    width="30"
                    height="30"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    className="text-clay"
                  >
                    <path d="M22 6l-10 7L2 6" />
                    <rect x="2" y="4" width="20" height="16" rx="2" />
                  </svg>
                </div>
                <h1 className="font-display mb-2 text-center text-[2rem] font-normal text-ink">Veja seu e-mail</h1>
                <p className="mb-8 text-center text-[14px] leading-relaxed text-mid">
                  Enviamos um e-mail para <strong className="text-ink">{email}</strong>. Abra-o e siga as instruções (se
                  já existir uma conta com este e-mail, o e-mail vai te ajudar a entrar nela em vez de criar uma nova).
                </p>

                {error && <ErrorBox msg={error} />}

                <div className="border border-mist mb-6 rounded-2xl bg-warm px-4 py-3.5">
                  <p className="text-xs leading-relaxed text-mid">
                    Assim que você confirmar pelo e-mail, esta aba pode ser fechada, o link já leva direto para o
                    próximo passo.
                  </p>
                </div>

                <div className="text-center">
                  <p className="mb-2 text-sm text-mid">Não recebeu o e-mail?</p>
                  <button
                    type="button"
                    onClick={handleResend}
                    disabled={resendCooldown > 0 || loading}
                    className="tabular-nums inline-flex min-h-11 items-center px-3 text-sm font-medium text-clay transition-colors hover:underline disabled:text-faint disabled:no-underline"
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
                    onClick={() => {
                      setStep('email');
                      setError('');
                    }}
                    className="mx-auto mt-2 flex min-h-11 items-center px-3 text-xs text-mid underline underline-offset-2 hover:text-ink"
                  >
                    Usar outro e-mail
                  </button>
                </div>
              </>
            )}

            {/* ── ETAPA 3: senha e dados extras ── */}
            {step === 'password' && (
              <>
                <div className="border mb-6 flex items-center gap-3 rounded-xl border-green-200 bg-green-50 p-3">
                  <svg
                    aria-hidden="true"
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="shrink-0 text-green-600"
                  >
                    <path d="M22 11.08V12a10 10 0 11-5.93-9.14" />
                    <polyline points="22 4 12 14.01 9 11.01" />
                  </svg>
                  <p className="text-sm font-medium text-green-700">E-mail confirmado! Agora crie sua senha.</p>
                </div>

                <h1 className="font-display mb-6 text-[2rem] font-normal text-ink">Crie sua senha</h1>

                {error && <ErrorBox msg={error} />}

                <form onSubmit={handleRegister} noValidate className="flex flex-col gap-5">
                  <div>
                    <label htmlFor="cad-senha" className="label">
                      Senha
                    </label>
                    <div className="relative">
                      <input
                        id="cad-senha"
                        type={showPass ? 'text' : 'password'}
                        value={password}
                        onChange={e => {
                          setPassword(e.target.value);
                          if (fieldErrors.password) setFieldError('password');
                        }}
                        className="input pr-11 text-base"
                        placeholder="8+ caracteres, evite senhas comuns"
                        autoComplete="new-password"
                        maxLength={PASSWORD_MAX}
                        aria-invalid={!!fieldErrors.password}
                        aria-describedby={fieldErrors.password ? 'err-password' : 'forca-senha'}
                        enterKeyHint="next"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass(p => !p)}
                        aria-label={showPass ? 'Ocultar senha' : 'Mostrar senha'}
                        className="absolute top-1/2 right-0.5 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-faint transition-[color,transform] duration-150 hover:text-ink active:scale-90"
                      >
                        <svg
                          aria-hidden="true"
                          width="18"
                          height="18"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                        >
                          {showPass ? (
                            <>
                              <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z" />
                              <circle cx="12" cy="12" r="3" />
                            </>
                          ) : (
                            <>
                              <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24" />
                              <line x1="1" y1="1" x2="23" y2="23" />
                            </>
                          )}
                        </svg>
                      </button>
                    </div>
                    <FieldError id="err-password" msg={fieldErrors.password} />
                    {/* Com erro no campo, o medidor não repete a mesma mensagem. */}
                    {!fieldErrors.password && <PasswordStrength id="forca-senha" password={password} email={email} />}
                  </div>

                  <div>
                    <label htmlFor="cad-senha2" className="label">
                      Repita a senha
                    </label>
                    <input
                      id="cad-senha2"
                      type="password"
                      value={confirm}
                      onChange={e => {
                        setConfirm(e.target.value);
                        if (fieldErrors.confirm) setFieldError('confirm');
                      }}
                      className="input text-base"
                      placeholder="Digite a senha novamente"
                      autoComplete="new-password"
                      maxLength={PASSWORD_MAX}
                      aria-invalid={!!fieldErrors.confirm}
                      aria-describedby={fieldErrors.confirm ? 'err-confirm' : undefined}
                    />
                    <FieldError id="err-confirm" msg={fieldErrors.confirm} />
                    {confirm && password === confirm && (
                      <p className="mt-1.5 flex animate-fade-in items-center gap-1 text-xs text-green-700">
                        <svg
                          aria-hidden="true"
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        Senhas iguais
                      </p>
                    )}
                  </div>

                  {/* Dados opcionais em accordeon */}
                  <details id="optional-data" className="border border-mist overflow-hidden rounded-2xl">
                    <summary className="flex min-h-11 cursor-pointer items-center px-4 py-3 text-sm text-mid transition-colors select-none hover:text-ink">
                      + Adicionar telefone e CPF (opcional)
                    </summary>
                    <div className="flex flex-col gap-4 px-4 pt-3 pb-4">
                      <div>
                        <label htmlFor="cad-tel" className="label">
                          Telefone / WhatsApp
                        </label>
                        <input
                          id="cad-tel"
                          type="tel"
                          value={phone}
                          onChange={e => {
                            setPhone(maskInput(e, phone, maskPhone));
                            if (fieldErrors.phone) setFieldError('phone');
                          }}
                          onBlur={() => phone && blurValidate('phone', validatePhone(phone))}
                          className="input"
                          placeholder="(47) 99999-0000"
                          autoComplete="tel"
                          inputMode="tel"
                          aria-invalid={!!fieldErrors.phone}
                          aria-describedby={fieldErrors.phone ? 'err-phone' : undefined}
                        />
                        <FieldError id="err-phone" msg={fieldErrors.phone} />
                      </div>
                      <div>
                        <label htmlFor="cad-cpf" className="label">
                          CPF
                        </label>
                        <input
                          id="cad-cpf"
                          type="text"
                          inputMode="numeric"
                          value={cpf}
                          onChange={e => {
                            setCpf(maskInput(e, cpf, maskCpf));
                            if (fieldErrors.cpf) setFieldError('cpf');
                          }}
                          onBlur={() => cpf && blurValidate('cpf', validateCpf(cpf))}
                          className="input"
                          placeholder="000.000.000-00"
                          autoComplete="off"
                          aria-invalid={!!fieldErrors.cpf}
                          aria-describedby={fieldErrors.cpf ? 'err-cpf' : undefined}
                        />
                        <FieldError id="err-cpf" msg={fieldErrors.cpf} />
                      </div>
                    </div>
                  </details>

                  {/* Checkbox de verdade (peer): antes um <div onClick> dentro do
                    <label> mudava o estado duas vezes por toque (o clique do div
                    e o do label no input escondido) e a caixa nunca marcava. */}
                  <label className="group flex min-h-11 cursor-pointer items-start gap-3 py-1">
                    <input
                      type="checkbox"
                      className="peer sr-only"
                      checked={lgpd}
                      onChange={e => {
                        setLgpd(e.target.checked);
                        if (fieldErrors.lgpd) setFieldError('lgpd');
                      }}
                      aria-invalid={!!fieldErrors.lgpd}
                      aria-describedby={fieldErrors.lgpd ? 'err-lgpd' : undefined}
                    />
                    <span
                      aria-hidden="true"
                      className="border mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-mist-d text-transparent transition-colors group-hover:border-clay/60 peer-checked:border-clay peer-checked:bg-clay peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-clay/40 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-paper"
                    >
                      <svg
                        aria-hidden="true"
                        width="11"
                        height="11"
                        viewBox="0 0 12 12"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                      >
                        <polyline points="2 6 5 9 10 3" />
                      </svg>
                    </span>
                    <span className="text-[13px] leading-relaxed text-mid">
                      Li e aceito os{' '}
                      <Link
                        href="/termos"
                        className="text-clay underline underline-offset-2"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Termos de Uso
                      </Link>{' '}
                      e a{' '}
                      <Link
                        href="/privacidade"
                        className="text-clay underline underline-offset-2"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Política de Privacidade
                      </Link>
                    </span>
                  </label>
                  <FieldError id="err-lgpd" msg={fieldErrors.lgpd} />

                  <button
                    type="submit"
                    disabled={loading}
                    className="btn-primary flex h-13 w-full items-center justify-center gap-2 text-[14px] font-semibold tracking-wide"
                  >
                    {loading ? (
                      <>
                        <span className="spinner" /> Criando conta…
                      </>
                    ) : (
                      'Criar minha conta'
                    )}
                  </button>
                </form>
              </>
            )}

            {/* ── DONE ── */}
            {step === 'done' && (
              <div role="status" className="py-10 text-center">
                <AuthStatusIcon tone="success" />
                <h2 className="font-display mb-2 text-2xl text-ink">Conta criada!</h2>
                <p className="text-[14px] text-mid">
                  Boas-vindas{name ? `, ${name.split(' ')[0]}` : ''}! Redirecionando…
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="bg-paper flex min-h-screen items-center justify-center">
          <span className="spinner-dark" />
        </div>
      }
    >
      <RegisterContent />
    </Suspense>
  );
}
