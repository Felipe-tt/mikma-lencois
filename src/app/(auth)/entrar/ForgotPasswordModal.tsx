'use client';

import { useState, useEffect, useRef } from 'react';

import { IconX, IconEnvelope } from '@/components/ui/Icon';
import { Overlay } from '@/components/ui/Overlay';
import { focusOnMount } from '@/lib/auth/formFocus';
import { useFlash } from '@/lib/hooks/useFlash';
import { getRecaptchaToken } from '@/lib/platform/recaptcha.client';

// ── Modal recuperação de senha ────────────────────────────────────────────────
export function ForgotPasswordModal({ defaultEmail, onClose }: { defaultEmail: string; onClose: () => void }) {
  const [email, setEmail] = useState(defaultEmail);
  const [step, setStep] = useState<'email' | 'sent'>('email');
  const [loading, setLoading] = useState(false);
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
    if (!email.trim() || loading) return;
    setLoading(true);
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
    if (resendCooldown > 0 || loading) return;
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
            className="absolute top-3 right-3 flex h-9 w-9 items-center justify-center rounded-full text-faint transition-[color,background-color,scale] duration-150 hover:bg-warm hover:text-ink active:scale-90"
          >
            <IconX size={20} strokeWidth={2} strokeLinecap="butt" strokeLinejoin="miter" />
          </button>

          {step === 'email' && (
            <>
              <p id="forgot-title" className="font-display mb-1 text-xl text-ink">
                Esqueceu a senha?
              </p>
              <p className="mb-6 text-sm leading-relaxed text-mid">
                Informe seu e-mail e enviaremos um link com um botão para criar uma nova senha.
              </p>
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
                  aria-disabled={loading || undefined}
                  className="btn-primary flex h-12 w-full items-center justify-center gap-2 text-sm font-semibold aria-disabled:cursor-wait"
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
                <IconEnvelope
                  size={26}
                  strokeWidth={1.5}
                  strokeLinecap="butt"
                  strokeLinejoin="miter"
                  className="text-clay"
                />
              </div>
              {/* O formulário some com o foco dentro: o foco vem para cá, e não
                  para o <body> (fora do modal). */}
              <p
                id="forgot-title"
                ref={focusOnMount}
                tabIndex={-1}
                className="font-display mb-1 text-xl text-ink outline-none"
              >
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
                  // aria-disabled: desabilitado ele perdia o foco no clique.
                  aria-disabled={resendCooldown > 0 || loading || undefined}
                  className="tabular-nums inline-flex min-h-11 items-center px-3 text-sm font-medium text-clay transition-colors hover:underline aria-disabled:cursor-default aria-disabled:text-faint aria-disabled:no-underline"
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
