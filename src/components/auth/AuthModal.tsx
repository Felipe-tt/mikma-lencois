'use client';
import { signInWithEmailAndPassword } from 'firebase/auth';
import Link from 'next/link';
import { useState, useEffect, useRef } from 'react';

import { LoginChallengeWaiting } from '@/components/auth/LoginChallengeWaiting';
import { PasskeySignInButton } from '@/components/auth/PasskeySignInButton';
import { PasswordInput } from '@/components/auth/PasswordInput';
import { BrandLogo } from '@/components/BrandLogo';
import { useAuthModal } from '@/components/providers/AuthModalContext';
import { GoogleSignInButton } from '@/components/ui/GoogleSignInButton';
import { IconAlert } from '@/components/ui/Icon';
import { rememberLoginTicket } from '@/lib/auth/loginTicket.client';
import { setReturnTo } from '@/lib/auth/returnTo';
import { retypePassword } from '@/lib/auth/retypePassword';
import { withSecondFactor } from '@/lib/auth/secondFactor';
import { readPendingPurchase } from '@/lib/cart/pendingPurchase';
import { auth } from '@/lib/firebase/client';
import { useFlash } from '@/lib/hooks/useFlash';
import { useLoginChallengePoll } from '@/lib/hooks/useLoginChallengePoll';
import { useOverlay } from '@/lib/hooks/useOverlay';
import { getRecaptchaToken } from '@/lib/platform/recaptcha.client';
import { userMessage } from '@/lib/platform/userMessage';
import {
  validateName,
  validateEmail,
  stripNameChars,
  suggestEmailFix,
  normalizeEmail,
  EMAIL_MAX,
  NAME_MAX,
} from '@/lib/validation/signup';

type SignupStep = 'form' | 'awaiting';
type ForgotStep = 'email' | 'sent';

export function AuthModal() {
  const { isOpen, mode, setMode, close, reason, allowGuest, continueAsGuest } = useAuthModal();
  const [guestLoading, setGuestLoading] = useState(false);
  // Foco automático no e-mail só com mouse: no celular ele abria o teclado
  // por cima do modal (e do "Continuar sem cadastro").
  const [finePointer] = useState(() => typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches);
  const [guestError, setGuestError] = useState('');
  async function handleGuest() {
    setGuestLoading(true);
    setGuestError('');
    const ok = await continueAsGuest();
    // Sucesso: o contexto roda a ação pendente e fecha o modal.
    if (!ok) setGuestError('A compra sem cadastro está indisponível agora. Entre ou crie sua conta.');
    setGuestLoading(false);
  }

  // ── Login ──
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [awaitingChallenge, setAwaitingChallenge] = useState(false);
  const [challengeExpired, setChallengeExpired] = useState(false);

  // ── Signup ──
  const [name, setName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupFieldErrors, setSignupFieldErrors] = useState<{ name?: string; email?: string }>({});
  const emailSuggestion = suggestEmailFix(signupEmail);
  const [signupStep, setSignupStep] = useState<SignupStep>('form');
  const [signupError, setSignupError] = useState('');
  const [signupLoading, setSignupLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  // ── Esqueci a senha ──
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotStep, setForgotStep] = useState<ForgotStep>('email');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotResendCooldown, setForgotResendCooldown] = useState(0);
  const [forgotResent, flashForgotResent, clearForgotResent] = useFlash(4000);

  const dialogRef = useRef<HTMLDivElement>(null);
  const { mounted, state } = useOverlay({ open: isOpen, onClose: close, panelRef: dialogRef });

  // Reseta o formulário depois que o modal some (não durante a saída,
  // senão o conteúdo troca enquanto ele ainda está na tela), pra não
  // reabrir com lixo do uso anterior.
  const [wasMounted, setWasMounted] = useState(mounted);
  if (mounted !== wasMounted) {
    setWasMounted(mounted);
    if (!mounted) {
      setEmail('');
      setPassword('');
      setLoginError('');
      setAwaitingChallenge(false);
      setChallengeExpired(false);
      setName('');
      setSignupEmail('');
      setSignupStep('form');
      setSignupError('');
      setSignupFieldErrors({});
      setForgotEmail('');
      setForgotStep('email');
      clearForgotResent();
    }
  }

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  useEffect(() => {
    if (forgotResendCooldown <= 0) return;
    const t = setTimeout(() => setForgotResendCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [forgotResendCooldown]);

  // Espera o clique no link do e-mail de confirmação (useLoginChallengePoll).
  useLoginChallengePoll(awaitingChallenge, email, password, setAwaitingChallenge, setChallengeExpired, setLoginError);

  // Early return só depois de TODOS os hooks: antes ficava acima do
  // hook do poll, e abrir o modal mudava a quantidade de hooks entre
  // renders (React quebra com "Rendered more hooks than during the
  // previous render").
  if (!mounted) return null;
  // Visitante que tocou em Adicionar/Comprar antes de criar a conta.
  const hasPendingPurchase = signupStep === 'awaiting' && !!readPendingPurchase();

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError('');
    setChallengeExpired(false);
    try {
      const recaptchaToken = await getRecaptchaToken('login');
      const rl = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, recaptchaToken }),
      });
      const rlData = await rl.json().catch(() => ({}));
      if (!rl.ok) throw new Error(rlData.error || 'Erro ao entrar');
      // O ticket (ou o id do desafio, que vira o ticket) fica só nesta aba.
      rememberLoginTicket(rlData.requiresEmailChallenge ? rlData.challenge : rlData.ticket);
      if (rlData.requiresEmailChallenge) {
        setAwaitingChallenge(true);
        setLoginLoading(false);
        return;
      }

      await withSecondFactor(() => signInWithEmailAndPassword(auth, email, password));
      // O AuthModalProvider detecta o login (via onAuthStateChanged) e
      // fecha o modal + roda a ação pendente sozinho, nada a fazer aqui.
    } catch (err: unknown) {
      const msg = userMessage(err, '');
      if (msg.includes('Muitas tentativas')) setLoginError(msg);
      else if (
        msg.includes('auth/invalid-credential') ||
        msg.includes('auth/wrong-password') ||
        msg.includes('auth/user-not-found')
      ) {
        setLoginError('E-mail ou senha incorretos.');
        retypePassword('modal-login-senha');
      } else if (msg.includes('auth/network-request-failed')) setLoginError('Erro de conexão. Verifique sua internet.');
      else if (msg.includes('auth/too-many-requests')) {
        setLoginError('Muitas tentativas. Tente novamente em alguns minutos.');
      } else if (msg.includes('auth/user-disabled')) {
        setLoginError('Esta conta está desativada. Fale com a loja pelo WhatsApp.');
      } else if (msg.includes('auth/invalid-email')) setLoginError('Confira o e-mail digitado.');
      else setLoginError(userMessage(err, 'Não foi possível entrar. Tente de novo.'));
    } finally {
      setLoginLoading(false);
    }
  }

  function signupName() {
    const r = validateName(name);
    return r.ok ? r.value : name.trim();
  }

  async function sendVerification(e: React.FormEvent) {
    e.preventDefault();
    setSignupError('');
    const nameRes = validateName(name);
    const emailRes = validateEmail(signupEmail);
    const errs: { name?: string; email?: string } = {};
    if (!nameRes.ok) errs.name = nameRes.error;
    if (!emailRes.ok) errs.email = emailRes.error;
    setSignupFieldErrors(errs);
    if (!nameRes.ok || !emailRes.ok) return;

    setSignupLoading(true);
    try {
      // Guarda onde a pessoa estava, o link do e-mail leva pra uma página
      // cheia (fora do modal), então é lá que usamos isso pra voltar aqui.
      setReturnTo(window.location.pathname + window.location.hash);
      const res = await fetch('/api/auth/send-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: signupName(), email: normalizeEmail(signupEmail) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error);
      setSignupStep('awaiting');
      setResendCooldown(60);
    } catch (err: unknown) {
      setSignupError(userMessage(err, 'Erro ao enviar. Tente novamente.'));
    } finally {
      setSignupLoading(false);
    }
  }

  async function handleResend() {
    if (resendCooldown > 0) return;
    setSignupLoading(true);
    setSignupError('');
    try {
      const res = await fetch('/api/auth/send-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: signupName(), email: normalizeEmail(signupEmail) }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error);
      setResendCooldown(60);
    } catch (err: unknown) {
      setSignupError(userMessage(err, 'Erro ao reenviar.'));
    } finally {
      setSignupLoading(false);
    }
  }

  async function sendForgotLink(e?: React.FormEvent) {
    e?.preventDefault();
    if (!forgotEmail.trim()) return;
    setForgotLoading(true);
    clearForgotResent();
    try {
      const recaptchaToken = await getRecaptchaToken('send_reset');
      await fetch('/api/auth/send-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: forgotEmail.trim().toLowerCase(), recaptchaToken }),
      });
    } finally {
      // Sempre avança, não revela se o e-mail existe ou não na base.
      setForgotStep('sent');
      setForgotResendCooldown(60);
      setForgotLoading(false);
    }
  }

  async function handleForgotResend() {
    if (forgotResendCooldown > 0) return;
    clearForgotResent();
    await sendForgotLink();
    flashForgotResent();
  }

  return (
    <div
      className="overlay-backdrop fixed inset-0 z-[60] flex items-center justify-center p-4"
      data-state={state}
      onClick={e => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'login' ? 'Entrar na sua conta' : mode === 'signup' ? 'Criar conta' : 'Recuperar senha'}
        data-variant="dialog"
        className="bg-paper overlay-panel relative max-h-[90dvh] w-full max-w-[420px] overflow-y-auto overscroll-contain rounded-3xl p-7 shadow-2xl sm:p-9"
      >
        <button
          type="button"
          onClick={close}
          aria-label="Fechar"
          className="absolute top-3 right-3 flex h-10 w-10 items-center justify-center rounded-full text-faint transition-[color,background-color,transform] duration-150 hover:bg-warm hover:text-ink active:scale-90"
        >
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        <Link href="/" className="mb-6 flex">
          <BrandLogo alt="Mikma Lençóis – início" className="h-7 w-auto object-contain" />
        </Link>

        {/* Contexto de por que o modal abriu (adicionar ao carrinho,
            favoritar...): sem isso a pessoa via só "Entrar" e não ligava
            o pedido de login ao botão que tinha tocado. */}
        {reason && mode !== 'forgot' && (
          <p className="-mt-1 mb-5 inline-flex items-center gap-2 rounded-full bg-clay/10 px-3.5 py-1.5 text-[12.5px] leading-snug font-medium text-clay">
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect x="3" y="11" width="18" height="11" rx="2" />
              <path d="M7 11V7a5 5 0 0110 0v4" />
            </svg>
            {reason}
          </p>
        )}

        {/* Carrinho e compra: dá para seguir sem criar conta (convidado). */}
        {allowGuest && mode === 'login' && (
          <div className="mb-7">
            <button
              type="button"
              onClick={handleGuest}
              disabled={guestLoading}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink text-[14px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-mid active:scale-[0.99] disabled:opacity-60"
            >
              {guestLoading ? (
                <>
                  <span className="spinner" aria-hidden="true" /> Abrindo…
                </>
              ) : (
                'Continuar sem cadastro'
              )}
            </button>
            <p className="mt-2 text-center text-[12px] text-faint">
              Só o e-mail no checkout. Dá para criar a conta depois.
            </p>
            {guestError && (
              <p role="alert" className="mt-2 text-center text-[12.5px] text-red-600">
                {guestError}
              </p>
            )}
            <div className="mt-6 flex items-center gap-3 text-[11px] tracking-[0.14em] text-faint uppercase">
              <span className="h-px flex-1 bg-mist" />
              ou entre na sua conta
              <span className="h-px flex-1 bg-mist" />
            </div>
          </div>
        )}

        {mode === 'login' ? (
          <>
            <h2 className="font-display mb-1 text-[1.7rem] font-normal text-ink">Entrar</h2>
            <p className="mb-6 text-[13px] text-mid">
              Não tem conta?{' '}
              <button
                type="button"
                onClick={() => setMode('signup')}
                className="font-medium text-clay transition-colors hover:text-clay-d"
              >
                Criar conta grátis
              </button>
            </p>

            {challengeExpired && (
              <div
                role="alert"
                className="border mb-5 flex animate-fade-in items-center gap-2 rounded-xl border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700"
              >
                <IconAlert size={16} className="shrink-0" />O link de confirmação expirou. Tente entrar novamente.
              </div>
            )}

            {awaitingChallenge ? (
              <LoginChallengeWaiting
                email={email}
                onCancel={() => {
                  setAwaitingChallenge(false);
                  setLoginError('');
                }}
              />
            ) : (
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
            )}
          </>
        ) : mode === 'signup' ? (
          <>
            {signupStep === 'form' && (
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
                <p className="mt-2 text-center text-[11.5px] text-faint">
                  Mais rápido: sem senha e sem e-mail de confirmação.
                </p>
                <div className="my-5 flex items-center gap-3">
                  <div className="divider flex-1" />
                  <span className="text-xs tracking-wider text-faint uppercase">ou com e-mail</span>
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
                      <p id="modal-err-name" role="alert" className="mt-1.5 text-xs text-red-600">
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
                      <p id="modal-err-email" role="alert" className="mt-1.5 text-xs text-red-600">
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
                    disabled={signupLoading}
                    className="btn-primary mt-1 flex h-12 w-full items-center justify-center gap-2 text-[13px] font-semibold tracking-wide"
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
            )}

            {signupStep === 'awaiting' && (
              <>
                <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-clay/10">
                  <svg
                    aria-hidden="true"
                    width="26"
                    height="26"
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
                <h2 className="font-display mb-2 text-center text-[1.5rem] font-normal text-ink">Veja seu e-mail</h2>
                <p className="mb-5 text-center text-[13px] leading-relaxed text-mid">
                  Enviamos um link para <strong className="text-ink">{signupEmail}</strong>. Abra o e-mail e clique no
                  botão <strong className="text-ink">&ldquo;Confirmar meu e-mail&rdquo;</strong>. Você volta para cá
                  exatamente de onde saiu.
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
                    disabled={resendCooldown > 0 || signupLoading}
                    className="tabular-nums inline-flex min-h-11 items-center px-3 text-sm font-medium text-clay transition-colors hover:underline disabled:text-faint disabled:no-underline"
                  >
                    {signupLoading
                      ? 'Enviando…'
                      : resendCooldown > 0
                        ? `Reenviar em ${resendCooldown}s`
                        : 'Enviar novamente'}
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
            )}
          </>
        ) : (
          // ── Esqueci a senha ──
          <>
            {forgotStep === 'email' && (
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
                  <button
                    type="submit"
                    disabled={forgotLoading}
                    className="btn-primary mt-1 flex h-12 w-full items-center justify-center gap-2 text-[13px] font-semibold tracking-wide"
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
            )}

            {forgotStep === 'sent' && (
              <>
                <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-clay/10">
                  <svg
                    aria-hidden="true"
                    width="26"
                    height="26"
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
                <h2 className="font-display mb-2 text-[1.5rem] font-normal text-ink">Veja seu e-mail</h2>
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
                    disabled={forgotResendCooldown > 0 || forgotLoading}
                    className="tabular-nums inline-flex min-h-11 items-center px-3 text-sm font-medium text-clay transition-colors hover:underline disabled:text-faint disabled:no-underline"
                  >
                    {forgotLoading
                      ? 'Enviando…'
                      : forgotResendCooldown > 0
                        ? `Reenviar em ${forgotResendCooldown}s`
                        : 'Reenviar link'}
                  </button>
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
            )}
          </>
        )}
      </div>
    </div>
  );
}
