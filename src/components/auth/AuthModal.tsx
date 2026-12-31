'use client';
import { signInWithEmailAndPassword } from 'firebase/auth';
import Link from 'next/link';
import { useCallback, useState, useEffect, useRef } from 'react';

import { LoginChallengeWaiting } from '@/components/auth/LoginChallengeWaiting';
import { BrandLogo } from '@/components/BrandLogo';
import { useAuthModal } from '@/components/providers/AuthModalContext';
import { IconAlert, IconX } from '@/components/ui/Icon';
import { focusField, retypePassword } from '@/lib/auth/formFocus';
import { loginError as describeLoginError } from '@/lib/auth/loginError';
import { rememberLoginTicket } from '@/lib/auth/loginTicket.client';
import { requestPasswordReset } from '@/lib/auth/requestPasswordReset';
import { setReturnTo } from '@/lib/auth/returnTo';
import { withSecondFactor } from '@/lib/auth/secondFactor';
import { readPendingPurchase } from '@/lib/cart/pendingPurchase';
import { auth } from '@/lib/firebase/client';
import { useFlash } from '@/lib/hooks/useFlash';
import { useLoginChallengePoll } from '@/lib/hooks/useLoginChallengePoll';
import { useOverlay } from '@/lib/hooks/useOverlay';
import { getRecaptchaToken } from '@/lib/platform/recaptcha.client';
import { userMessage } from '@/lib/platform/userMessage';
import { validateName, validateEmail, suggestEmailFix, normalizeEmail } from '@/lib/validation/signup';

import { LoginForm } from './AuthModalLogin';
import { ForgotForm, ForgotSent, SignupAwaiting, SignupForm } from './AuthModalSteps';

type SignupStep = 'form' | 'awaiting';

/** Manda (ou reenvia) o e-mail com o link do cadastro. */
async function postVerification(name: string, email: string) {
  // Sem o token, com o reCAPTCHA ligado o servidor recusava todo cadastro
  // pelo modal ("Verificação de segurança falhou").
  const recaptchaToken = await getRecaptchaToken('send_verification');
  const res = await fetch('/api/auth/send-verification', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email: normalizeEmail(email), recaptchaToken }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error);
}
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
  const [loginError, setLoginErrorText] = useState('');
  // Erro da senha: lido pelo campo (aria-describedby), que recebe o foco.
  // O role="alert" fica para o erro sem campo, senão era lido duas vezes.
  const [loginErrorOnField, setLoginErrorOnField] = useState(false);
  // Estável: vai para o efeito do desafio por e-mail e do passkey.
  const setLoginError = useCallback((msg: string) => {
    setLoginErrorText(msg);
    setLoginErrorOnField(false);
  }, []);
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
  // Erro que aparece ao sair de um campo do cadastro: lido uma vez por esta
  // região (os erros dos campos não são role="alert"; ver SignupForm).
  const [signupNotice, setSignupNotice] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  // ── Esqueci a senha ──
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotStep, setForgotStep] = useState<ForgotStep>('email');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState('');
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
      setSignupNotice('');
      setForgotEmail('');
      setForgotStep('email');
      setForgotError('');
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

  // Trocar entre Entrar, Criar conta e Esqueci a senha desmonta o botão
  // tocado: o foco saía do modal (caía no <body>) e, no celular, o leitor
  // de tela perdia o lugar. Volta para o painel, que tem o nome da etapa.
  useEffect(() => {
    if (!mounted) return;
    const raf = requestAnimationFrame(() => {
      const panel = dialogRef.current;
      if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [mounted, mode, awaitingChallenge]);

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
    // Botão com aria-disabled enquanto entra: o Enter repetido para aqui.
    if (loginLoading) return;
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
      const { message, field } = describeLoginError(err);
      setLoginError(message);
      if (field === 'password') {
        setLoginErrorOnField(true);
        retypePassword('modal-login-senha');
      } else if (field === 'email') focusField('modal-login-email');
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
    if (signupLoading) return;
    setSignupError('');
    setSignupNotice('');
    const nameRes = validateName(name);
    const emailRes = validateEmail(signupEmail);
    const errs: { name?: string; email?: string } = {};
    if (!nameRes.ok) errs.name = nameRes.error;
    if (!emailRes.ok) errs.email = emailRes.error;
    setSignupFieldErrors(errs);
    if (!nameRes.ok || !emailRes.ok) {
      focusField(errs.name ? 'modal-signup-name' : 'modal-signup-email');
      return;
    }

    setSignupLoading(true);
    try {
      // Guarda onde a pessoa estava, o link do e-mail leva pra uma página
      // cheia (fora do modal), então é lá que usamos isso pra voltar aqui.
      setReturnTo(window.location.pathname + window.location.search + window.location.hash);
      await postVerification(signupName(), signupEmail);
      setSignupStep('awaiting');
      setResendCooldown(60);
    } catch (err: unknown) {
      setSignupError(userMessage(err, 'Não foi possível enviar o e-mail. Tente de novo.'));
    } finally {
      setSignupLoading(false);
    }
  }

  async function handleResend() {
    if (resendCooldown > 0 || signupLoading) return;
    setSignupLoading(true);
    setSignupError('');
    try {
      await postVerification(signupName(), signupEmail);
      setResendCooldown(60);
    } catch (err: unknown) {
      setSignupError(userMessage(err, 'Não foi possível reenviar agora. Tente de novo em instantes.'));
    } finally {
      setSignupLoading(false);
    }
  }

  /** true = pedido aceito (a recusa aparece no formulário). */
  async function sendForgotLink(e?: React.FormEvent): Promise<boolean> {
    e?.preventDefault();
    if (!forgotEmail.trim() || forgotLoading) return false;
    setForgotLoading(true);
    setForgotError('');
    clearForgotResent();
    try {
      await requestPasswordReset(forgotEmail);
      setForgotStep('sent');
      setForgotResendCooldown(60);
      return true;
    } catch (err: unknown) {
      setForgotError(userMessage(err, 'Não foi possível enviar o link. Tente de novo.'));
      return false;
    } finally {
      setForgotLoading(false);
    }
  }

  async function handleForgotResend() {
    if (forgotResendCooldown > 0 || forgotLoading) return;
    if (await sendForgotLink()) flashForgotResent();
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
          className="absolute top-3 right-3 flex h-10 w-10 items-center justify-center rounded-full text-faint transition-[color,background-color,scale] duration-150 hover:bg-warm hover:text-ink active:scale-90"
        >
          <IconX size={20} strokeWidth={2} strokeLinecap="butt" strokeLinejoin="miter" />
        </button>

        <Link href="/" onClick={close} className="mb-6 flex">
          <BrandLogo alt="Mikma Lençóis – início" className="h-7 w-auto object-contain" />
        </Link>

        {/* Contexto de por que o modal abriu (adicionar ao carrinho,
            favoritar...): sem isso a pessoa via só "Entrar" e não ligava
            o pedido de login ao botão que tinha tocado. */}
        {reason && mode !== 'forgot' && (
          // Frase simples acima do título, sem pílula nem cadeado: é um
          // recado ("Entre para salvar nos favoritos."), não um selo.
          <p className="-mt-1 mb-4 text-[13.5px] leading-snug text-mid">{reason}</p>
        )}

        {/* Carrinho e compra: dá para seguir sem criar conta (convidado). */}
        {allowGuest && mode === 'login' && (
          <div className="mb-7">
            <button
              type="button"
              onClick={handleGuest}
              disabled={guestLoading}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink text-[14px] font-semibold text-paper transition-[background-color,scale] duration-150 hover:bg-mid active:scale-[0.99] disabled:opacity-60"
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
            <div className="mt-6 flex items-center gap-3 text-[12.5px] text-faint">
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
              <LoginForm
                setMode={setMode}
                finePointer={finePointer}
                email={email}
                setEmail={setEmail}
                password={password}
                setPassword={setPassword}
                loginError={loginError}
                loginErrorOnField={loginErrorOnField}
                setLoginError={setLoginError}
                loginLoading={loginLoading}
                setForgotEmail={setForgotEmail}
                setForgotStep={setForgotStep}
                handleLogin={handleLogin}
              />
            )}
          </>
        ) : mode === 'signup' ? (
          <>
            <p aria-live="polite" className="sr-only">
              {signupNotice}
            </p>
            {signupStep === 'form' && (
              <SignupForm
                setMode={setMode}
                finePointer={finePointer}
                name={name}
                setName={setName}
                signupEmail={signupEmail}
                setSignupEmail={setSignupEmail}
                signupFieldErrors={signupFieldErrors}
                setSignupFieldErrors={setSignupFieldErrors}
                emailSuggestion={emailSuggestion}
                signupError={signupError}
                setSignupError={setSignupError}
                signupLoading={signupLoading}
                setSignupNotice={setSignupNotice}
                sendVerification={sendVerification}
              />
            )}

            {signupStep === 'awaiting' && (
              <SignupAwaiting
                signupEmail={signupEmail}
                setSignupStep={setSignupStep}
                signupError={signupError}
                setSignupError={setSignupError}
                signupLoading={signupLoading}
                resendCooldown={resendCooldown}
                hasPendingPurchase={hasPendingPurchase}
                handleResend={handleResend}
              />
            )}
          </>
        ) : (
          // ── Esqueci a senha ──
          <>
            {forgotStep === 'email' && (
              <ForgotForm
                setMode={setMode}
                finePointer={finePointer}
                forgotEmail={forgotEmail}
                setForgotEmail={setForgotEmail}
                forgotLoading={forgotLoading}
                forgotError={forgotError}
                sendForgotLink={sendForgotLink}
              />
            )}

            {forgotStep === 'sent' && (
              <ForgotSent
                setMode={setMode}
                forgotEmail={forgotEmail}
                forgotLoading={forgotLoading}
                forgotError={forgotError}
                forgotResendCooldown={forgotResendCooldown}
                forgotResent={forgotResent}
                handleForgotResend={handleForgotResend}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
