'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useRef, useState, Suspense } from 'react';

import { AuthStatusIcon } from '@/components/auth/AuthStatusIcon';
import { BrandLogo } from '@/components/BrandLogo';
import { userMessage } from '@/lib/platform/userMessage';

type Action = 'confirm' | 'deny';

/**
 * Página do link do e-mail de confirmação de login. Abrir o link não
 * confirma nada: antivírus de e-mail (comuns em e-mail de empresa) abrem os
 * links sozinhos e aprovariam o login de quem tem a senha. A pessoa escolhe
 * "Sim, fui eu" ou "Não fui eu"; o segundo bloqueia a tentativa e já leva a
 * criar uma senha nova, porque quem tentou entrar acertou a senha.
 */
function ConfirmContent() {
  const params = useSearchParams();
  const email = params.get('email') ?? '';
  const token = params.get('token') ?? '';
  // Veio do botão "Não fui eu" do e-mail.
  const denyFirst = params.get('acao') === 'negar';
  const incomplete = !email || !token;

  const [state, setState] = useState<'ask' | 'ok' | 'denied' | 'error'>(incomplete ? 'error' : 'ask');
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState(incomplete ? 'Link incompleto. Faça login novamente.' : '');
  const [resetUrl, setResetUrl] = useState('');
  // Depois de tocar num botão, a pergunta some e entra o resultado: sem isto
  // o foco caía no <body> e o leitor de tela não dizia o que aconteceu.
  // Abrir um link incompleto não mexe no foco (nada foi tocado).
  const acted = useRef(false);
  const sending = useRef(false);
  const focusResult = (el: HTMLHeadingElement | null) => {
    if (el && acted.current) el.focus();
  };

  async function send(action: Action) {
    // aria-disabled e não disabled: o botão segura o foco enquanto envia, e
    // o toque repetido para aqui.
    if (sending.current) return;
    sending.current = true;
    acted.current = true;
    setBusy(action);
    try {
      const res = await fetch(
        action === 'confirm' ? '/api/auth/login-confirm-challenge' : '/api/auth/login-deny-challenge',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, token }),
        },
      );
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error);
      if (action === 'deny') {
        setResetUrl(typeof d.reset === 'string' && d.reset.startsWith('/redefinir-senha?') ? d.reset : '');
        setState('denied');
      } else {
        setState('ok');
      }
    } catch (err: unknown) {
      setState('error');
      setError(
        userMessage(
          err,
          action === 'confirm'
            ? 'Não foi possível confirmar o login.'
            : 'Não foi possível bloquear agora. Tente de novo.',
        ),
      );
    } finally {
      sending.current = false;
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[420px] py-10 text-center">
      <Link href="/" className="mb-10 flex justify-center">
        <BrandLogo alt="Mikma Lençóis – início" className="h-9 w-auto object-contain" />
      </Link>

      {state === 'ask' && (
        <div className="animate-fade-in">
          <AuthStatusIcon tone="shield" />
          <h1 className="font-display mb-2 text-2xl font-normal text-ink">
            {denyFirst ? 'Bloquear esta tentativa?' : 'Foi você que tentou entrar?'}
          </h1>
          <p className="mb-8 text-sm leading-relaxed text-mid">
            {denyFirst ? (
              <>
                Quem tentou entrar na conta <strong className="break-all text-ink">{email}</strong> sabe a sua senha.
                Bloqueie a tentativa e crie uma senha nova agora.
              </>
            ) : (
              <>
                Alguém digitou a senha certa da conta <strong className="break-all text-ink">{email}</strong>. No e-mail
                estão o horário, o aparelho e de onde foi.
              </>
            )}
          </p>
          <div className="flex flex-col gap-3" aria-busy={busy !== null}>
            {denyFirst ? (
              <>
                <button
                  type="button"
                  onClick={() => send('deny')}
                  aria-disabled={busy !== null || undefined}
                  className="btn-primary-lg w-full gap-2"
                >
                  {busy === 'deny' ? (
                    <>
                      <span className="spinner" aria-hidden="true" /> Bloqueando…
                    </>
                  ) : (
                    'Bloquear e criar senha nova'
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => send('confirm')}
                  aria-disabled={busy !== null || undefined}
                  className="mx-auto inline-flex min-h-11 items-center px-3 text-sm font-medium text-clay hover:underline aria-disabled:cursor-wait aria-disabled:no-underline aria-disabled:opacity-60"
                >
                  {busy === 'confirm' ? 'Confirmando…' : 'Na verdade fui eu, confirmar'}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => send('confirm')}
                  aria-disabled={busy !== null || undefined}
                  className="btn-primary-lg w-full gap-2"
                >
                  {busy === 'confirm' ? (
                    <>
                      <span className="spinner" aria-hidden="true" /> Confirmando…
                    </>
                  ) : (
                    'Sim, fui eu'
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => send('deny')}
                  aria-disabled={busy !== null || undefined}
                  className="btn-outline-lg w-full gap-2"
                >
                  {busy === 'deny' ? (
                    <>
                      <span className="spinner-dark" aria-hidden="true" /> Bloqueando…
                    </>
                  ) : (
                    'Não fui eu'
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {state === 'ok' && (
        <div role="status" className="animate-fade-in">
          <AuthStatusIcon tone="success" />
          <h1
            ref={focusResult}
            tabIndex={-1}
            aria-describedby="confirmar-resultado"
            className="font-display mb-2 text-2xl font-normal text-ink focus:outline-none"
          >
            Login confirmado!
          </h1>
          <p id="confirmar-resultado" className="text-sm text-mid">
            Pode fechar esta aba e voltar para a tela onde você digitou sua senha: ela continua sozinha em alguns
            segundos.
          </p>
        </div>
      )}

      {state === 'denied' && (
        <div role="status" className="animate-fade-in">
          <AuthStatusIcon tone="shield" />
          <h1
            ref={focusResult}
            tabIndex={-1}
            aria-describedby="confirmar-resultado"
            className="font-display mb-2 text-2xl font-normal text-ink focus:outline-none"
          >
            Tentativa bloqueada
          </h1>
          <p id="confirmar-resultado" className="mb-8 text-sm leading-relaxed text-mid">
            Essa entrada não acontece mais. Mas quem tentou sabe a sua senha: crie uma nova agora. Com a senha nova,
            todos os aparelhos conectados à conta saem.
          </p>
          {resetUrl ? (
            <Link href={resetUrl} className="btn-primary-lg w-full">
              Criar senha nova
            </Link>
          ) : (
            <>
              <p className="mb-6 text-sm text-mid">Na tela de login, use &quot;Esqueci minha senha&quot;.</p>
              <Link
                href="/entrar"
                className="btn-primary inline-flex h-12 items-center justify-center px-8 text-[13px] font-semibold"
              >
                Ir para o login
              </Link>
            </>
          )}
        </div>
      )}

      {state === 'error' && (
        <div role="status" className="animate-fade-in">
          <AuthStatusIcon tone="error" />
          <h1
            ref={focusResult}
            tabIndex={-1}
            aria-describedby="confirmar-resultado"
            className="font-display mb-2 text-2xl font-normal text-ink focus:outline-none"
          >
            Não foi possível concluir
          </h1>
          <p id="confirmar-resultado" className="mb-6 text-sm text-mid">
            {error}
          </p>
          <Link
            href="/entrar"
            className="btn-primary inline-flex h-12 items-center justify-center px-8 text-[13px] font-semibold"
          >
            Voltar para o login
          </Link>
        </div>
      )}
    </div>
  );
}

export default function ConfirmLoginPage() {
  return (
    <div className="bg-paper flex min-h-screen items-center justify-center p-6">
      <Suspense fallback={<div className="spinner-dark mx-auto" />}>
        <ConfirmContent />
      </Suspense>
    </div>
  );
}
