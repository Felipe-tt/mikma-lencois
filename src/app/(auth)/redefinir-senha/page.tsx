'use client';
import { signInWithEmailAndPassword } from 'firebase/auth';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, useEffect, Suspense } from 'react';

import { AuthStatusIcon } from '@/components/auth/AuthStatusIcon';
import { PasswordStrength } from '@/components/auth/PasswordStrength';
import { BrandLogo } from '@/components/BrandLogo';
import { IconAlert } from '@/components/ui/Icon';
import { rememberLoginTicket } from '@/lib/auth/loginTicket.client';
import { withSecondFactor } from '@/lib/auth/secondFactor';
import { auth } from '@/lib/firebase/client';
import { userMessage } from '@/lib/platform/userMessage';
import { PASSWORD_MAX, PASSWORD_MIN } from '@/lib/validation/password';

function ResetForm() {
  const router = useRouter();
  const params = useSearchParams();
  const emailParam = params.get('email') ?? '';
  const tokenParam = params.get('token') ?? '';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [checking, setChecking] = useState(true);
  const [linkInvalid, setLinkInvalid] = useState('');

  // Se não veio com os params (acesso direto), redireciona. Navegação
  // completa: com router.replace logo na carga, a página de login ficava
  // com dois <title> (o de "Redefinir senha" não saía do <head>).
  useEffect(() => {
    if (!emailParam || !tokenParam) window.location.replace('/entrar');
  }, [emailParam, tokenParam]);

  // Valida o token assim que a página carrega, sem o usuário digitar nada,
  // o próprio clique no botão do e-mail já trouxe tudo que é necessário.
  useEffect(() => {
    if (!emailParam || !tokenParam) return;
    (async () => {
      try {
        const res = await fetch(`/api/auth/reset-password?email=${encodeURIComponent(emailParam)}&token=${tokenParam}`);
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error);
        setChecking(false);
      } catch (err: unknown) {
        setLinkInvalid(userMessage(err, 'Link inválido ou expirado.'));
        setChecking(false);
      }
    })();
  }, [emailParam, tokenParam]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < PASSWORD_MIN) return setError(`A senha precisa ter pelo menos ${PASSWORD_MIN} caracteres.`);
    if (password !== confirm) return setError('As senhas não são iguais. Confira e tente de novo.');

    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailParam, token: tokenParam, newPassword: password }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error);
      rememberLoginTicket(d.ticket);

      // Login automático: a pessoa acabou de definir esta senha agora
      // mesmo, então já temos tudo para autenticar direto no client,
      // sem precisar pedir a senha de novo na tela de login.
      try {
        await withSecondFactor(() => signInWithEmailAndPassword(auth, emailParam, password));
      } catch (loginErr) {
        // Troca de senha já aconteceu com sucesso, se o login automático
        // falhar por qualquer motivo, a pessoa ainda consegue entrar
        // manualmente com a senha nova na tela de login.
        console.error('[redefinir-senha] login automático falhou', loginErr);
      }

      setDone(true);
      setTimeout(() => router.push('/'), 2500);
    } catch (err: unknown) {
      setError(userMessage(err, 'Erro ao redefinir. Tente novamente.'));
    } finally {
      setLoading(false);
    }
  }

  if (checking) {
    return (
      <div role="status" className="py-10 text-center">
        <span className="spinner-dark mx-auto" aria-hidden="true" />
        <p className="mt-4 text-sm text-mid">Verificando link…</p>
      </div>
    );
  }

  if (linkInvalid) {
    return (
      <div className="animate-fade-in py-10 text-center">
        <AuthStatusIcon tone="error" />
        <h1 className="font-display mb-2 text-2xl font-normal text-ink">Link inválido</h1>
        {/* O servidor às vezes devolve só "Link inválido": não repete o título. */}
        {!/^link inválido\.?$/i.test(linkInvalid.trim()) && <p className="mb-2 text-sm text-mid">{linkInvalid}</p>}
        {/* Próximo passo claro: pedir outro link (antes só voltava ao login,
          e a pessoa tinha que achar o "Esqueci minha senha" de novo). */}
        <p className="mb-6 text-sm text-mid">Peça um link novo: ele vale por pouco tempo e só o último funciona.</p>
        <div className="flex flex-col items-center gap-2">
          <Link
            href="/entrar?esqueci=1"
            className="btn-primary inline-flex h-12 items-center justify-center px-8 text-[13px] font-semibold"
          >
            Pedir um link novo
          </Link>
          <Link
            href="/entrar"
            className="inline-flex min-h-11 items-center px-3 text-[13px] text-mid underline underline-offset-2 hover:text-ink"
          >
            Voltar para o login
          </Link>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div role="status" className="animate-fade-in py-10 text-center">
        <AuthStatusIcon tone="success" />
        <h1 className="font-display mb-2 text-2xl font-normal text-ink">Senha redefinida!</h1>
        <p className="text-sm text-mid">Sua nova senha está ativa. Redirecionando…</p>
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      <h1 className="font-display mb-2 text-[2rem] font-normal text-ink">Nova senha</h1>
      <p className="mb-8 text-[14px] leading-relaxed text-mid">
        Crie uma senha nova para a conta <strong className="break-all text-ink">{emailParam}</strong>.
      </p>

      {error && (
        <div
          role="alert"
          className="border mb-5 flex animate-fade-in items-start gap-2.5 rounded-xl border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <IconAlert size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
        {/* Campo escondido com o e-mail: o gerenciador de senhas salva a
            senha nova na conta certa (sem ele, salvava sem usuário). */}
        <input type="email" name="email" autoComplete="username" value={emailParam} readOnly hidden />
        <div>
          <label htmlFor="nova-senha" className="label">
            Nova senha
          </label>
          <div className="relative">
            <input
              id="nova-senha"
              type={showPass ? 'text' : 'password'}
              value={password}
              onChange={e => {
                setPassword(e.target.value);
                if (error) setError('');
              }}
              className="input pr-11 text-base"
              placeholder={`${PASSWORD_MIN}+ caracteres, evite senhas comuns`}
              autoComplete="new-password"
              maxLength={PASSWORD_MAX}
              aria-describedby="forca-nova-senha"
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
          <PasswordStrength id="forca-nova-senha" password={password} email={emailParam} />
        </div>

        <div>
          <label htmlFor="nova-senha2" className="label">
            Repita a nova senha
          </label>
          <input
            id="nova-senha2"
            type="password"
            value={confirm}
            onChange={e => {
              setConfirm(e.target.value);
              if (error) setError('');
            }}
            className="input text-base"
            placeholder="Digite a senha novamente"
            autoComplete="new-password"
            maxLength={PASSWORD_MAX}
            enterKeyHint="done"
          />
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

        <button
          type="submit"
          disabled={loading}
          className="btn-primary mt-1 flex h-12 w-full items-center justify-center gap-2 text-[14px] font-semibold"
        >
          {loading ? (
            <>
              <span className="spinner" /> Salvando…
            </>
          ) : (
            'Salvar nova senha'
          )}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-mid">
        Lembrou a senha?{' '}
        <Link href="/entrar" className="font-medium text-clay hover:underline">
          Entrar
        </Link>
      </p>
    </div>
  );
}

export default function RedefinirSenhaPage() {
  return (
    <div className="bg-paper flex min-h-screen">
      <div className="border-mist hidden w-[42%] flex-col justify-between border-r bg-warm p-12 lg:flex xl:p-16">
        <Link href="/">
          <BrandLogo alt="Mikma Lençóis – início" className="h-9 w-auto object-contain" />
        </Link>
        <div>
          <p className="font-display mb-4 text-[clamp(1.8rem,2.5vw,2.6rem)] leading-[1.08] font-normal text-ink">
            Nova
            <br />
            <em className="text-clay not-italic">senha.</em>
          </p>
          <p className="max-w-[26ch] text-[13px] leading-relaxed text-mid">
            Crie uma senha nova e segura para acessar sua conta.
          </p>
        </div>
        <p className="text-xs tracking-widest text-faint uppercase">Blumenau · SC · Brasil</p>
      </div>

      <div className="flex min-h-screen flex-1 flex-col justify-center p-6 sm:p-12">
        <div className="mx-auto w-full max-w-[400px]">
          <Link href="/" className="mb-8 flex lg:hidden">
            <BrandLogo alt="Mikma Lençóis – início" className="h-8 w-auto object-contain" />
          </Link>
          <Suspense fallback={<div className="spinner-dark mx-auto" />}>
            <ResetForm />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
