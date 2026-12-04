'use client';
import { userMessage } from '@/lib/userMessage';
import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { signInWithEmailAndPassword } from 'firebase/auth';
import {
  validateName, validateEmail, stripNameChars, suggestEmailFix, normalizeEmail, EMAIL_MAX, NAME_MAX,
} from '@/lib/validation/signup';
import { auth } from '@/lib/firebase/client';
import { useAuthModal } from '@/lib/auth/AuthModalContext';
import { setReturnTo } from '@/lib/auth/returnTo';
import { readPendingPurchase } from '@/lib/pendingPurchase';
import { GoogleSignInButton } from '@/components/ui/GoogleSignInButton';
import { PasskeySignInButton } from '@/components/auth/PasskeySignInButton';
import { BrandLogo } from '@/components/BrandLogo';
import { getRecaptchaToken } from '@/lib/recaptcha-client';
import { IconAlert } from '@/components/ui/Icon';
import { PasswordInput } from '@/components/auth/PasswordInput';
import { useOverlay } from '@/lib/hooks/useOverlay';
import { withSecondFactor } from '@/lib/auth/secondFactor';
import { readLoginTicket, rememberLoginTicket } from '@/lib/auth/loginTicketClient';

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
    setGuestLoading(true); setGuestError('');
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
  const [forgotResent, setForgotResent] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const { mounted, state } = useOverlay({ open: isOpen, onClose: close, panelRef: dialogRef });

  // Reseta o formulário depois que o modal some (não durante a saída,
  // senão o conteúdo troca enquanto ele ainda está na tela), pra não
  // reabrir com lixo do uso anterior.
  const [wasMounted, setWasMounted] = useState(mounted);
  if (mounted !== wasMounted) {
    setWasMounted(mounted);
    if (!mounted) {
      setEmail(''); setPassword(''); setLoginError('');
      setAwaitingChallenge(false); setChallengeExpired(false);
      setName(''); setSignupEmail(''); setSignupStep('form'); setSignupError(''); setSignupFieldErrors({});
      setForgotEmail(''); setForgotStep('email'); setForgotResent(false);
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

  // Poll pra saber se a pessoa confirmou pelo link do e-mail (mesmo
  // mecanismo da tela /entrar — ver comentário lá e em
  // reset-password/route.ts sobre por que não dá pra usar
  // createCustomToken neste projeto).
  useEffect(() => {
    if (!awaitingChallenge) return;
    let cancelled = false;
    const startedAt = Date.now();

    const interval = setInterval(async () => {
      if (cancelled) return;
      if (Date.now() - startedAt > 10 * 60 * 1000) {
        setChallengeExpired(true);
        setAwaitingChallenge(false);
        return;
      }
      try {
        const res = await fetch(`/api/auth/login-challenge-status?email=${encodeURIComponent(email)}&challenge=${encodeURIComponent(readLoginTicket() ?? '')}`);
        const d = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (d.expired) {
          setChallengeExpired(true);
          setAwaitingChallenge(false);
          return;
        }
        if (d.denied) {
          setAwaitingChallenge(false);
          setLoginError('Esta entrada foi bloqueada pelo "Não fui eu" do e-mail. Se foi você, entre de novo.');
          return;
        }
        if (d.confirmed) {
          setAwaitingChallenge(false);
          try {
            await withSecondFactor(() => signInWithEmailAndPassword(auth, email, password));
          } catch {
            setLoginError('Confirmado, mas não foi possível concluir o login. Tente novamente.');
          }
        }
      } catch {
        // soluço de rede num poll não deve derrubar a espera
      }
    }, 3000);

    return () => { cancelled = true; clearInterval(interval); };
  }, [awaitingChallenge, email, password]);

  // Early return só depois de TODOS os hooks: antes ficava acima do
  // useEffect do poll, e abrir o modal mudava a quantidade de hooks entre
  // renders (React quebra com "Rendered more hooks than during the
  // previous render").
  if (!mounted) return null;
  // Visitante que tocou em Adicionar/Comprar antes de criar a conta.
  const hasPendingPurchase = signupStep === 'awaiting' && !!readPendingPurchase();

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginLoading(true); setLoginError(''); setChallengeExpired(false);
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
      else if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password') || msg.includes('auth/user-not-found')) setLoginError('E-mail ou senha incorretos.');
      else if (msg.includes('auth/network-request-failed')) setLoginError('Erro de conexão. Verifique sua internet.');
      else if (msg.includes('auth/too-many-requests')) setLoginError('Muitas tentativas. Tente novamente em alguns minutos.');
      else if (msg.includes('auth/user-disabled')) setLoginError('Esta conta está desativada. Fale com a loja pelo WhatsApp.');
      else if (msg.includes('auth/invalid-email')) setLoginError('Confira o e-mail digitado.');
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
    setSignupLoading(true); setSignupError('');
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
    setForgotLoading(true); setForgotResent(false);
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
    setForgotResent(false);
    await sendForgotLink();
    setForgotResent(true);
    setTimeout(() => setForgotResent(false), 4000);
  }

  return (
    <div
      className="overlay-backdrop fixed inset-0 z-[60] flex items-center justify-center p-4"
      data-state={state}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'login' ? 'Entrar na sua conta' : mode === 'signup' ? 'Criar conta' : 'Recuperar senha'}
        data-variant="dialog"
        className="overlay-panel relative w-full max-w-[420px] bg-paper shadow-2xl rounded-3xl p-7 sm:p-9 max-h-[90dvh] overflow-y-auto overscroll-contain"
      >
        <button type="button" onClick={close} aria-label="Fechar" className="absolute top-3 right-3 w-10 h-10 rounded-full flex items-center justify-center text-faint hover:text-ink hover:bg-warm active:scale-90 transition-[color,background-color,transform] duration-150">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        <Link href="/" className="flex mb-6">
          <BrandLogo alt="Mikma Lençóis – início" className="h-7 w-auto object-contain" />
        </Link>

        {/* Contexto de por que o modal abriu (adicionar ao carrinho,
            favoritar...): sem isso a pessoa via só "Entrar" e não ligava
            o pedido de login ao botão que tinha tocado. */}
        {reason && mode !== 'forgot' && (
          <p className="mb-5 -mt-1 inline-flex items-center gap-2 rounded-full bg-clay/10 text-clay px-3.5 py-1.5 text-[12.5px] font-medium leading-snug">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>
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
              className="w-full h-12 rounded-full bg-ink text-paper text-[14px] font-semibold hover:bg-mid active:scale-[0.99] transition-[background-color,transform] duration-150 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {guestLoading ? <span className="spinner" /> : 'Continuar sem cadastro'}
            </button>
            <p className="text-[12px] text-faint text-center mt-2">Só o e-mail no checkout. Dá para criar a conta depois.</p>
            {guestError && <p role="alert" className="text-[12.5px] text-red-600 text-center mt-2">{guestError}</p>}
            <div className="flex items-center gap-3 mt-6 text-[11px] uppercase tracking-[0.14em] text-faint">
              <span className="h-px flex-1 bg-mist" />ou entre na sua conta<span className="h-px flex-1 bg-mist" />
            </div>
          </div>
        )}

        {mode === 'login' ? (
          <>
            <h2 className="font-display font-normal text-ink text-[1.7rem] mb-1">Entrar</h2>
            <p className="text-[13px] text-mid mb-6">
              Não tem conta?{' '}
              <button type="button" onClick={() => setMode('signup')} className="text-clay font-medium hover:text-clay-d transition-colors">
                Criar conta grátis
              </button>
            </p>

            {challengeExpired && (
              <div className="mb-5 px-4 py-3 bg-amber-50 border border-amber-200 text-sm text-amber-700 flex items-center gap-2 rounded-xl">
                <IconAlert size={16} className="shrink-0" />
                O link de confirmação expirou. Tente entrar novamente.
              </div>
            )}

            {loginError && (
              <div className="mb-5 px-4 py-3 bg-red-50 border border-red-200 text-sm text-red-700 flex items-center gap-2 rounded-xl">
                <IconAlert size={16} className="shrink-0" />
                {loginError}
              </div>
            )}

            {awaitingChallenge ? (
              <div className="border border-mist bg-warm rounded-2xl px-6 py-8 text-center">
                <div className="w-14 h-14 rounded-full bg-clay/10 flex items-center justify-center mx-auto mb-5">
                  <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-clay">
                    <path d="M22 6l-10 7L2 6" /><rect x="2" y="4" width="20" height="16" rx="2" />
                  </svg>
                </div>
                <p className="font-display text-xl text-ink mb-1">Confirme por e-mail</p>
                <p className="text-sm text-mid mb-6 leading-relaxed">
                  Por segurança, enviamos um link de confirmação para{' '}
                  <strong className="text-ink">{email}</strong>. Clique nele — esta tela
                  continua sozinha assim que você confirmar.
                </p>
                <div className="flex items-center justify-center gap-2 text-xs text-faint mb-4">
                  <span className="spinner-dark" style={{ width: 14, height: 14 }} />
                  Aguardando confirmação…
                </div>
                <button
                  type="button"
                  onClick={() => { setAwaitingChallenge(false); setLoginError(''); }}
                  className="text-sm text-clay font-medium hover:underline"
                >
                  Cancelar e voltar
                </button>
              </div>
            ) : (
              <>
                <form onSubmit={handleLogin} className="flex flex-col gap-4">
                  <div>
                    <label htmlFor="modal-login-email" className="label">E-mail</label>
                    <input id="modal-login-email" type="email" required value={email} onChange={e => setEmail(e.target.value)}
                      className="input" placeholder="seu@email.com" autoComplete="email" autoFocus={finePointer} />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="modal-login-senha" className="label !mb-0">Senha</label>
                      <button
                        type="button"
                        onClick={() => { setForgotEmail(email); setForgotStep('email'); setMode('forgot'); }}
                        className="text-xs text-clay hover:text-clay-d transition-colors py-2 -my-2"
                      >
                        Esqueci minha senha
                      </button>
                    </div>
                    <PasswordInput id="modal-login-senha" required value={password} onChange={e => setPassword(e.target.value)}
                      placeholder="Sua senha" autoComplete="current-password" />
                  </div>
                  <button type="submit" disabled={loginLoading}
                    className="btn-primary w-full h-12 text-[13px] font-semibold tracking-wide flex items-center justify-center gap-2 mt-1">
                    {loginLoading ? <><span className="spinner" /><span>Entrando…</span></> : 'Entrar na minha conta'}
                  </button>
                </form>

                <div className="flex items-center gap-3 my-5">
                  <div className="flex-1 divider" /><span className="text-xs text-faint uppercase tracking-wider">ou</span><div className="flex-1 divider" />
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
                <h2 className="font-display font-normal text-ink text-[1.7rem] mb-1">Criar conta</h2>
                <p className="text-[13px] text-mid mb-6">
                  Já tem conta?{' '}
                  <button type="button" onClick={() => setMode('login')} className="text-clay font-medium hover:text-clay-d transition-colors">
                    Entrar
                  </button>
                </p>

                {signupError && (
                  <div className="mb-5 px-4 py-3 bg-red-50 border border-red-200 text-sm text-red-700 flex items-center gap-2 rounded-xl">
                    <IconAlert size={16} className="shrink-0" />
                    {signupError}
                  </div>
                )}

                {/* Google primeiro: entra na hora, sem ir até o e-mail confirmar. */}
                <GoogleSignInButton onError={setSignupError} />
                <p className="mt-2 text-center text-[11.5px] text-faint">Mais rápido: sem senha e sem e-mail de confirmação.</p>
                <div className="flex items-center gap-3 my-5">
                  <div className="flex-1 divider" /><span className="text-xs text-faint uppercase tracking-wider">ou com e-mail</span><div className="flex-1 divider" />
                </div>

                <form onSubmit={sendVerification} noValidate className="flex flex-col gap-4">
                  <div>
                    <label htmlFor="modal-signup-name" className="label">Seu nome completo</label>
                    <input id="modal-signup-name" type="text" value={name}
                      onChange={e => { setName(stripNameChars(e.target.value)); setSignupFieldErrors(f => ({ ...f, name: undefined })); }}
                      onBlur={() => { if (!name) return; const r = validateName(name); setSignupFieldErrors(f => ({ ...f, name: r.ok ? undefined : r.error })); }}
                      className="input" placeholder="Maria da Silva" autoComplete="name" autoCapitalize="words"
                      maxLength={NAME_MAX} spellCheck={false}
                      aria-invalid={!!signupFieldErrors.name} aria-describedby={signupFieldErrors.name ? 'modal-err-name' : undefined}
                      autoFocus={finePointer} />
                    {signupFieldErrors.name && <p id="modal-err-name" role="alert" className="mt-1.5 text-xs text-red-600">{signupFieldErrors.name}</p>}
                  </div>
                  <div>
                    <label htmlFor="modal-signup-email" className="label">Seu e-mail</label>
                    <input id="modal-signup-email" type="email" value={signupEmail}
                      onChange={e => { setSignupEmail(e.target.value.replace(/\s/g, '')); setSignupFieldErrors(f => ({ ...f, email: undefined })); }}
                      onBlur={() => { if (!signupEmail) return; const r = validateEmail(signupEmail); setSignupFieldErrors(f => ({ ...f, email: r.ok ? undefined : r.error })); }}
                      className="input" placeholder="seu@email.com" autoComplete="email" inputMode="email"
                      autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={EMAIL_MAX}
                      aria-invalid={!!signupFieldErrors.email} aria-describedby={signupFieldErrors.email ? 'modal-err-email' : undefined} />
                    {signupFieldErrors.email && <p id="modal-err-email" role="alert" className="mt-1.5 text-xs text-red-600">{signupFieldErrors.email}</p>}
                    {!signupFieldErrors.email && emailSuggestion && (
                      <p className="mt-1.5 text-xs text-mid">
                        Você quis dizer{' '}
                        <button type="button" onClick={() => setSignupEmail(emailSuggestion)}
                          className="text-clay font-medium underline underline-offset-2">{emailSuggestion}</button>?
                      </p>
                    )}
                    <p className="mt-1.5 text-xs text-mid">Vamos te enviar um e-mail com um botão para confirmar.</p>
                  </div>
                  <button type="submit" disabled={signupLoading}
                    className="btn-primary w-full h-12 text-[13px] font-semibold tracking-wide flex items-center justify-center gap-2 mt-1">
                    {signupLoading ? <><span className="spinner" /> Enviando…</> : 'Continuar'}
                  </button>
                </form>
              </>
            )}

            {signupStep === 'awaiting' && (
              <>
                <div className="w-14 h-14 rounded-full bg-clay/10 flex items-center justify-center mx-auto mb-5">
                  <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-clay">
                    <path d="M22 6l-10 7L2 6" /><rect x="2" y="4" width="20" height="16" rx="2" />
                  </svg>
                </div>
                <h2 className="font-display font-normal text-ink text-[1.5rem] mb-2 text-center">Veja seu e-mail</h2>
                <p className="text-[13px] text-mid mb-5 leading-relaxed text-center">
                  Enviamos um link para <strong className="text-ink">{signupEmail}</strong>. Abra o e-mail e clique no botão{' '}
                  <strong className="text-ink">&ldquo;Confirmar meu e-mail&rdquo;</strong>. Você volta para cá exatamente de onde saiu.
                </p>
                {hasPendingPurchase && (
                  <p className="mb-5 rounded-2xl bg-clay/10 text-clay px-4 py-3 text-[13px] font-medium leading-snug text-center">
                    Assim que você confirmar o e-mail, o produto entra no carrinho.
                  </p>
                )}

                {signupError && (
                  <div className="mb-5 px-4 py-3 bg-red-50 border border-red-200 text-sm text-red-700 rounded-xl">{signupError}</div>
                )}

                <div className="text-center">
                  <p className="text-sm text-mid mb-2">Não recebeu o e-mail?</p>
                  <button onClick={handleResend} disabled={resendCooldown > 0 || signupLoading}
                    className="text-sm text-clay font-medium hover:underline disabled:text-faint disabled:no-underline transition-colors">
                    {signupLoading ? 'Enviando…' : resendCooldown > 0 ? `Reenviar em ${resendCooldown}s` : 'Enviar novamente'}
                  </button>
                  <p className="text-xs text-faint mt-2">Verifique também a caixa de spam.</p>
                  <button onClick={() => { setSignupStep('form'); setSignupError(''); }}
                    className="block mx-auto mt-4 text-xs text-faint hover:text-mid underline underline-offset-2">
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
                <h2 className="font-display font-normal text-ink text-[1.5rem] mb-1">Esqueceu a senha?</h2>
                <p className="text-[13px] text-mid mb-6 leading-relaxed">
                  Informe seu e-mail e enviaremos um link com um botão para criar uma nova senha.
                </p>
                <form onSubmit={sendForgotLink} className="flex flex-col gap-4">
                  <div>
                    <label htmlFor="modal-forgot-email" className="label">Seu e-mail</label>
                    <input id="modal-forgot-email" type="email" value={forgotEmail} onChange={e => setForgotEmail(e.target.value)}
                      className="input" placeholder="seu@email.com" autoComplete="email" autoFocus={finePointer} />
                  </div>
                  <button type="submit" disabled={forgotLoading}
                    className="btn-primary w-full h-12 text-[13px] font-semibold tracking-wide flex items-center justify-center gap-2 mt-1">
                    {forgotLoading ? <><span className="spinner" /> Enviando…</> : 'Enviar link'}
                  </button>
                </form>
                <button type="button" onClick={() => setMode('login')}
                  className="block mx-auto mt-5 text-xs text-faint hover:text-mid underline underline-offset-2">
                  Voltar para o login
                </button>
              </>
            )}

            {forgotStep === 'sent' && (
              <>
                <div className="w-14 h-14 rounded-full bg-clay/10 flex items-center justify-center mb-5">
                  <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-clay">
                    <path d="M22 6l-10 7L2 6" /><rect x="2" y="4" width="20" height="16" rx="2" />
                  </svg>
                </div>
                <h2 className="font-display font-normal text-ink text-[1.5rem] mb-2">Veja seu e-mail</h2>
                <p className="text-[13px] text-mid mb-6 leading-relaxed">
                  Se este e-mail estiver cadastrado, enviamos um link para <strong className="text-ink">{forgotEmail}</strong>. Clique no botão{' '}
                  <strong className="text-ink">&ldquo;Criar nova senha&rdquo;</strong> no e-mail para continuar.
                </p>
                <div className="text-center">
                  <p className="text-xs text-faint mb-1">Não recebeu? Verifique o spam.</p>
                  <button onClick={handleForgotResend} disabled={forgotResendCooldown > 0 || forgotLoading}
                    className="text-sm text-clay font-medium hover:underline disabled:text-faint transition-colors">
                    {forgotLoading ? 'Enviando…' : forgotResendCooldown > 0 ? `Reenviar em ${forgotResendCooldown}s` : 'Reenviar link'}
                  </button>
                  {forgotResent && <p className="text-xs text-green-600 mt-2">E-mail reenviado.</p>}
                </div>
                <button type="button" onClick={() => setMode('login')}
                  className="block mx-auto mt-5 text-xs text-faint hover:text-mid underline underline-offset-2">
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
