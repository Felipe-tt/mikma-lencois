'use client';
import { userMessage } from '@/lib/userMessage';
import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from '@/lib/firebase/client';
import Link from 'next/link';
import { BrandLogo } from '@/components/BrandLogo';
import { IconAlert } from '@/components/ui/Icon';
import { withSecondFactor } from '@/lib/auth/secondFactor';
import { rememberLoginTicket } from '@/lib/auth/loginTicketClient';

function PasswordStrength({ password }: { password: string }) {
  const checks = [
    { label: 'Mínimo 8 caracteres', ok: password.length >= 8 },
    { label: 'Letra maiúscula', ok: /[A-Z]/.test(password) },
    { label: 'Número', ok: /[0-9]/.test(password) },
  ];
  const score = checks.filter(c => c.ok).length;
  if (!password) return null;
  return (
    <div className="mt-2 space-y-1">
      <div className="flex gap-1">
        {[0,1,2].map(i => (
          <div key={i} className={`h-1 flex-1 rounded-full transition-colors ${
            i < score ? ['bg-red-400','bg-yellow-400','bg-green-500'][score-1] : 'bg-mist'
          }`} />
        ))}
      </div>
      <p className={`text-xs ${score===3?'text-green-500':score===2?'text-yellow-500':'text-red-400'}`}>
        {score===3?'Senha forte':score===2?'Senha média':'Senha fraca, adicione maiúscula e número'}
      </p>
    </div>
  );
}

function ResetForm() {
  const router    = useRouter();
  const params    = useSearchParams();
  const emailParam = params.get('email') ?? '';
  const tokenParam = params.get('token') ?? '';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm]   = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError]       = useState('');
  const [loading, setLoading]   = useState(false);
  const [done, setDone]         = useState(false);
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
    if (password.length < 8) return setError('A senha precisa ter pelo menos 8 caracteres.');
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

  if (checking) return (
    <div className="py-10 text-center">
      <span className="spinner-dark mx-auto" />
      <p className="mt-4 text-sm text-mid">Verificando link…</p>
    </div>
  );

  if (linkInvalid) return (
    <div className="py-10 text-center">
      <div className="border mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full border-red-100 bg-red-50">
        <IconAlert size={40} strokeWidth={1.5} className="text-red-500" />
      </div>
      <h2 className="font-display mb-2 text-2xl text-ink">Link inválido</h2>
      <p className="mb-6 text-sm text-mid">{linkInvalid}</p>
      <Link href="/entrar" className="btn-primary inline-flex h-12 items-center justify-center px-8 text-[13px] font-semibold">
        Voltar para o login
      </Link>
    </div>
  );

  if (done) return (
    <div className="py-10 text-center">
      <div className="border mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full border-green-100 bg-green-50">
        <svg aria-hidden="true" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-green-500">
          <path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>
        </svg>
      </div>
      <h2 className="font-display mb-2 text-2xl text-ink">Senha redefinida!</h2>
      <p className="text-sm text-mid">Sua nova senha está ativa. Redirecionando…</p>
    </div>
  );

  return (
    <>
      <h1 className="font-display mb-2 text-[2rem] font-normal text-ink">Nova senha</h1>
      <p className="mb-8 text-[14px] leading-relaxed text-mid">
        Crie uma senha nova para a conta <strong className="text-ink">{emailParam}</strong>.
      </p>

      {error && (
        <div className="border mb-5 flex items-start gap-2.5 rounded-xl border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <IconAlert size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <div>
          <label htmlFor="nova-senha" className="label">Nova senha</label>
          <div className="relative">
            <input id="nova-senha" type={showPass ? 'text' : 'password'} value={password}
              onChange={e => setPassword(e.target.value)}
              className="input pr-11 text-base" placeholder="Mínimo 8 caracteres"
              autoComplete="new-password" autoFocus />
            <button type="button" onClick={() => setShowPass(p => !p)} aria-label={showPass ? "Ocultar senha" : "Mostrar senha"} aria-pressed={showPass}
              className="absolute top-1/2 right-3 -translate-y-1/2 p-1 text-mist hover:text-mid">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                {showPass
                  ? <><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></>
                  : <><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></>}
              </svg>
            </button>
          </div>
          <PasswordStrength password={password} />
        </div>

        <div>
          <label htmlFor="nova-senha2" className="label">Repita a nova senha</label>
          <input id="nova-senha2" type="password" value={confirm} onChange={e => setConfirm(e.target.value)}
            className="input text-base" placeholder="Digite a senha novamente"
            autoComplete="new-password" />
          {confirm && password === confirm && (
            <p className="mt-1.5 flex items-center gap-1 text-xs text-green-500">Senhas iguais</p>
          )}
        </div>

        <button type="submit" disabled={loading}
          className="btn-primary mt-1 flex h-12 w-full items-center justify-center gap-2 text-[14px] font-semibold">
          {loading ? <><span className="spinner"/> Salvando…</> : 'Salvar nova senha'}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-mid">
        Lembrou a senha?{' '}
        <Link href="/entrar" className="font-medium text-clay hover:underline">Entrar</Link>
      </p>
    </>
  );
}

export default function RedefinirSenhaPage() {
  return (
    <div className="bg-paper flex min-h-screen">
      <div className="border-mist hidden w-[42%] flex-col justify-between border-r bg-warm p-12 lg:flex xl:p-16">
        <Link href="/"><BrandLogo alt="Mikma Lençóis – início" className="h-9 w-auto object-contain" /></Link>
        <div>
          <p className="font-display mb-4 text-[clamp(1.8rem,2.5vw,2.6rem)] leading-[1.08] font-normal text-ink">
            Nova<br /><em className="text-clay not-italic">senha.</em>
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
