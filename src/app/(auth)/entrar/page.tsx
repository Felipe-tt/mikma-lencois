'use client';
import { signInWithEmailAndPassword } from 'firebase/auth';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useEffect, useRef, useSyncExternalStore } from 'react';

import { LoginChallengeWaiting } from '@/components/auth/LoginChallengeWaiting';
import { PasskeySignInButton, usePasskeyAutofill } from '@/components/auth/PasskeySignInButton';
import { PasswordInput } from '@/components/auth/PasswordInput';
import { BrandLogo } from '@/components/BrandLogo';
import { useAuth } from '@/components/providers/AuthContext';
import { GoogleSignInButton } from '@/components/ui/GoogleSignInButton';
import { IconAlert } from '@/components/ui/Icon';
import { Overlay } from '@/components/ui/Overlay';
import { rememberLoginTicket } from '@/lib/auth/loginTicket.client';
import { consumeReturnTo, peekReturnTo, returnToReason } from '@/lib/auth/returnTo';
import { retypePassword } from '@/lib/auth/retypePassword';
import { withSecondFactor } from '@/lib/auth/secondFactor';
import { auth } from '@/lib/firebase/client';
import { useFlash } from '@/lib/hooks/useFlash';
import { useLoginChallengePoll } from '@/lib/hooks/useLoginChallengePoll';
import { getRecaptchaToken } from '@/lib/platform/recaptcha.client';
import { userMessage } from '@/lib/platform/userMessage';

// ── Modal recuperação de senha ────────────────────────────────────────────────
function ForgotPasswordModal({ defaultEmail, onClose }: { defaultEmail: string; onClose: () => void }) {
  const [email, setEmail] = useState(defaultEmail);
  const [step, setStep] = useState<'email' | 'sent'>('email');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resent, flashResent, clearResent] = useFlash(4000);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  async function sendLink(e?: React.FormEvent) {
    e?.preventDefault();
    if (!email.trim()) return;
    setLoading(true);
    setError('');
    clearResent();
    try {
      const recaptchaToken = await getRecaptchaToken('send_reset');
      const res = await fetch('/api/auth/send-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), recaptchaToken }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error);
      setStep('sent');
      setResendCooldown(60);
    } catch {
      // Sempre avança, não revela se e-mail existe
      setStep('sent');
      setResendCooldown(60);
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    if (resendCooldown > 0) return;
    clearResent();
    await sendLink();
    flashResent();
  }

  return (
    <Overlay
      onClose={onClose}
      labelledBy="forgot-title"
      className="bg-paper relative w-full max-w-sm rounded-3xl p-8 shadow-2xl"
    >
      {close => (
        <>
          <button
            type="button"
            onClick={close}
            aria-label="Fechar"
            className="absolute top-3 right-3 flex h-9 w-9 items-center justify-center rounded-full text-faint transition-[color,background-color,transform] duration-150 hover:bg-warm hover:text-ink active:scale-90"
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

          {step === 'email' && (
            <>
              <p id="forgot-title" className="font-display mb-1 text-xl text-ink">
                Esqueceu a senha?
              </p>
              <p className="mb-6 text-sm leading-relaxed text-mid">
                Informe seu e-mail e enviaremos um link com um botão para criar uma nova senha.
              </p>
              {error && (
                <p
                  role="alert"
                  className="border mb-4 rounded-xl border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600"
                >
                  {error}
                </p>
              )}
              <form onSubmit={sendLink} className="flex flex-col gap-4">
                <div>
                  <label htmlFor="forgot-email" className="label">
                    Seu e-mail
                  </label>
                  <input
                    id="forgot-email"
                    ref={inputRef}
                    autoFocus
                    type="email"
                    required
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    className="input text-base"
                    placeholder="seu@email.com"
                    autoComplete="email"
                    spellCheck={false}
                    enterKeyHint="send"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="btn-primary flex h-12 w-full items-center justify-center gap-2 text-sm font-semibold"
                >
                  {loading ? (
                    <>
                      <span className="spinner" /> Enviando…
                    </>
                  ) : (
                    'Enviar link'
                  )}
                </button>
              </form>
            </>
          )}

          {step === 'sent' && (
            <div role="status" className="animate-fade-in">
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
              <p id="forgot-title" className="font-display mb-1 text-xl text-ink">
                Veja seu e-mail
              </p>
              <p className="mb-6 text-sm leading-relaxed text-mid">
                Se este e-mail estiver cadastrado, enviamos um link para <strong className="text-ink">{email}</strong>.
                Clique no botão <strong className="text-ink">&ldquo;Criar nova senha&rdquo;</strong> no e-mail para
                continuar.
              </p>
              <div className="text-center">
                <p className="text-xs text-faint">Não recebeu? Verifique o spam.</p>
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={resendCooldown > 0 || loading}
                  className="tabular-nums inline-flex min-h-11 items-center px-3 text-sm font-medium text-clay transition-colors hover:underline disabled:text-faint disabled:no-underline"
                >
                  {loading ? 'Enviando…' : resendCooldown > 0 ? `Reenviar em ${resendCooldown}s` : 'Reenviar link'}
                </button>
                {resent && (
                  <p role="status" className="animate-fade-in text-xs text-green-700">
                    E-mail reenviado.
                  </p>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </Overlay>
  );
}

const noopSubscribe = () => () => {};

export default function LoginPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  // "Criar senha nova" do e-mail de acesso novo (lib/email/newDeviceEmail.ts)
  // abre o "Esqueci minha senha", mesmo com a conta aberta neste aparelho.
  // Espera saber quem está conectado, para já trazer o e-mail da conta.
  const forgotFromEmail = useSyncExternalStore(
    noopSubscribe,
    () => new URLSearchParams(window.location.search).get('esqueci') === '1',
    () => false,
  );
  const [forgotFromEmailClosed, setForgotFromEmailClosed] = useState(false);
  const forgotOpen = showForgot || (forgotFromEmail && !forgotFromEmailClosed && !authLoading);
  // Quando o reCAPTCHA vem com score "suspeito, mas não claramente bot",
  // a API pede confirmação extra por e-mail antes de liberar o login
  // (ver checkRecaptchaScore em src/lib/platform/recaptcha.ts). Essa tela some
  // sozinha assim que a pessoa clica no link do e-mail, via polling.
  const [awaitingChallenge, setAwaitingChallenge] = useState(false);
  const [challengeExpired, setChallengeExpired] = useState(false);

  // Por que caiu aqui (ex: tentou abrir o carrinho deslogado). Só no
  // navegador: no servidor não há sessionStorage.
  const returnReason = useSyncExternalStore(
    noopSubscribe,
    () => returnToReason(peekReturnTo()),
    () => null,
  );

  useEffect(() => {
    if (user && !forgotOpen) router.push(consumeReturnTo() ?? '/');
  }, [user, router, forgotOpen]);

  // Espera o clique no link do e-mail de confirmação (useLoginChallengePoll).
  useLoginChallengePoll(awaitingChallenge, email, password, setAwaitingChallenge, setChallengeExpired, setError);

  usePasskeyAutofill(setError, !awaitingChallenge);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    setChallengeExpired(false);
    try {
      // Rate limit check primeiro
      const recaptchaToken = await getRecaptchaToken('login');
      const rl = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, recaptchaToken }),
      });
      const rlData = await rl.json().catch(() => ({}));
      if (!rl.ok) {
        throw new Error(rlData.error || 'Erro ao entrar');
      }
      // O ticket (ou o id do desafio, que vira o ticket) fica só nesta aba.
      rememberLoginTicket(rlData.requiresEmailChallenge ? rlData.challenge : rlData.ticket);
      if (rlData.requiresEmailChallenge) {
        setAwaitingChallenge(true);
        setLoading(false);
        return;
      }

      // Firebase Auth é a fonte da verdade para a senha
      await withSecondFactor(() => signInWithEmailAndPassword(auth, email, password));
      // Redirect fica a cargo do useEffect acima (respeita returnTo, e
      // evita corrida: se pusesse aqui, sobrescreveria o destino certo
      // com '/' antes do consumeReturnTo() do effect rodar).
    } catch (err: unknown) {
      if (err instanceof Error) {
        const msg = err.message;
        if (msg.includes('Muitas tentativas')) {
          setError(msg);
        } else if (
          msg.includes('auth/invalid-credential') ||
          msg.includes('auth/wrong-password') ||
          msg.includes('auth/user-not-found')
        ) {
          setError('E-mail ou senha incorretos.');
          retypePassword('login-senha');
        } else if (msg.includes('auth/too-many-requests')) {
          setError('Muitas tentativas. Tente novamente em alguns minutos.');
        } else if (msg.includes('auth/network-request-failed')) {
          setError('Erro de conexão. Verifique sua internet.');
        } else if (msg.includes('auth/user-disabled')) {
          setError('Esta conta está desativada. Fale com a loja pelo WhatsApp.');
        } else if (msg.includes('auth/invalid-email')) {
          setError('Confira o e-mail digitado.');
          document.getElementById('login-email')?.focus();
        } else if (/^(Firebase|auth\/)/i.test(msg) || !msg) {
          // Nunca mostra texto cru do Firebase ("Firebase: Error (auth/...)").
          setError('Não foi possível entrar. Tente de novo.');
        } else {
          setError(userMessage(err, 'Não foi possível entrar. Tente de novo.'));
        }
      } else {
        setError('Não foi possível entrar. Tente de novo.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      {forgotOpen && (
        <ForgotPasswordModal
          defaultEmail={email || user?.email || ''}
          onClose={() => {
            setShowForgot(false);
            setForgotFromEmailClosed(true);
          }}
        />
      )}

      <div className="bg-paper flex min-h-screen">
        {/* Painel esquerdo, logo em destaque */}
        <div className="border-mist relative hidden w-[45%] flex-col justify-between overflow-hidden border-r bg-warm p-12 lg:flex xl:w-1/2 xl:p-16">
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
              Bem-vindo
              <br />
              de <em className="text-clay">volta.</em>
            </p>
            <p className="max-w-[30ch] text-[14px] leading-relaxed text-mid">Lençóis de qualidade direto de fábrica.</p>
            <p className="mt-10 border-t border-mist-d/60 pt-6 text-[11px] tracking-[0.2em] text-faint uppercase">
              Blumenau · SC · Brasil
            </p>
          </div>
        </div>

        {/* Formulário */}
        <div className="bg-paper flex flex-1 items-center justify-center p-6 sm:p-12">
          <div className="w-full max-w-[400px]">
            <Link href="/" className="mb-10 flex lg:hidden">
              <BrandLogo alt="Mikma Lençóis – início" className="h-8 w-auto object-contain" />
            </Link>

            {returnReason && (
              <p className="mb-5 inline-flex animate-fade-in items-center gap-2 rounded-full bg-clay/10 px-3.5 py-1.5 text-[12.5px] font-medium text-clay">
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
                >
                  <rect x="3" y="11" width="18" height="11" rx="2" />
                  <path d="M7 11V7a5 5 0 0110 0v4" />
                </svg>
                {returnReason}
              </p>
            )}
            <h1 className="font-display mb-2 text-[2.2rem] leading-tight font-normal text-ink">Entrar</h1>
            <p className="mb-8 text-[14px] text-mid">
              Não tem conta?{' '}
              <Link href="/cadastro" className="font-medium text-clay transition-colors hover:text-clay-d">
                Criar conta grátis
              </Link>
            </p>

            {challengeExpired && (
              <div
                role="alert"
                className="border mb-6 flex animate-fade-in items-center gap-2 rounded-xl border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700"
              >
                <IconAlert size={16} className="shrink-0" />O link de confirmação expirou. Tente entrar novamente.
              </div>
            )}

            {awaitingChallenge ? (
              <LoginChallengeWaiting
                email={email}
                onCancel={() => {
                  setAwaitingChallenge(false);
                  setError('');
                }}
              />
            ) : (
              <form onSubmit={handleSubmit} className="flex flex-col gap-5">
                <div>
                  <label htmlFor="login-email" className="label">
                    E-mail
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    value={email}
                    onChange={e => {
                      setEmail(e.target.value);
                      if (error) setError('');
                    }}
                    className="input"
                    placeholder="seu@email.com"
                    autoComplete="email webauthn"
                    spellCheck={false}
                    enterKeyHint="next"
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label htmlFor="login-senha" className="label !mb-0">
                      Senha
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowForgot(true)}
                      className="-my-3.5 py-3.5 text-xs text-clay transition-colors hover:text-clay-d"
                    >
                      Esqueci minha senha
                    </button>
                  </div>
                  <PasswordInput
                    id="login-senha"
                    required
                    value={password}
                    onChange={e => {
                      setPassword(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder="Sua senha"
                    autoComplete="current-password"
                    enterKeyHint="go"
                    aria-describedby={error ? 'login-erro' : undefined}
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="btn-primary flex h-12 w-full items-center justify-center gap-2 text-[13px] font-semibold tracking-wide"
                >
                  {loading ? (
                    <>
                      <span className="spinner" />
                      <span>Entrando…</span>
                    </>
                  ) : (
                    'Entrar na minha conta'
                  )}
                </button>
              </form>
            )}

            {/* Erro logo abaixo do botão que a pessoa acabou de tocar. Em cima
                do formulário ele empurrava os campos e o próprio botão para
                baixo no instante do toque, e puxava tudo de volta ao digitar. */}
            {error && (
              <div
                id="login-erro"
                role="alert"
                className="border mt-4 flex animate-fade-in items-start gap-2 rounded-xl border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                <IconAlert size={16} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {!awaitingChallenge && (
              <>
                <div className="my-6 flex items-center gap-3">
                  <div className="divider flex-1" />
                  <span className="text-xs tracking-wider text-faint uppercase">ou</span>
                  <div className="divider flex-1" />
                </div>

                <div className="flex flex-col gap-3">
                  <PasskeySignInButton onError={setError} />
                  <GoogleSignInButton onError={setError} />
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
