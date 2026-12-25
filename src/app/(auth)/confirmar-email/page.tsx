'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, Suspense } from 'react';

import { AuthStatusIcon } from '@/components/auth/AuthStatusIcon';
import { BrandLogo } from '@/components/BrandLogo';
import { userMessage } from '@/lib/platform/userMessage';

function ConfirmContent() {
  const router = useRouter();
  const params = useSearchParams();
  const email = params.get('email') ?? '';
  const token = params.get('token') ?? '';

  const incomplete = !email || !token;
  const [result, setState] = useState<'checking' | 'ok' | 'error'>('checking');
  const [fetchError, setError] = useState('');
  const state = incomplete ? 'error' : result;
  const error = incomplete ? 'Link incompleto. Solicite um novo e-mail de confirmação.' : fetchError;

  useEffect(() => {
    if (incomplete) return;

    (async () => {
      try {
        const res = await fetch('/api/auth/verify-code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, token }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error);
        setState('ok');
        // Pequena pausa para a pessoa ver a confirmação, depois segue
        // direto para a etapa de criar senha, sem precisar digitar nada.
        setTimeout(() => {
          router.push(`/cadastro?step=password&email=${encodeURIComponent(email)}&token=${token}`);
        }, 1200);
      } catch (err: unknown) {
        setState('error');
        setError(userMessage(err, 'Não foi possível confirmar seu e-mail.'));
      }
    })();
  }, [email, token, incomplete, router]);

  return (
    <div className="mx-auto w-full max-w-[420px] py-10 text-center">
      <Link href="/" className="mb-10 flex justify-center">
        <BrandLogo alt="Mikma Lençóis – início" className="h-9 w-auto object-contain" />
      </Link>

      {state === 'checking' && (
        <div role="status">
          {/* Mesmo tamanho do ícone das outras etapas (h-20 + mb-6): o
              título não pula quando a confirmação chega. */}
          <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center">
            <span className="spinner-dark" aria-hidden="true" />
          </div>
          <h1 className="font-display mb-2 text-2xl font-normal text-ink">Confirmando seu e-mail…</h1>
          <p className="text-sm text-mid">Só um instante.</p>
        </div>
      )}

      {state === 'ok' && (
        <div role="status" className="animate-fade-in">
          <AuthStatusIcon tone="success" />
          <h1 className="font-display mb-2 text-2xl font-normal text-ink">E-mail confirmado!</h1>
          <p className="text-sm text-mid">Levando você para criar sua senha…</p>
        </div>
      )}

      {state === 'error' && (
        <div role="status" className="animate-fade-in">
          <AuthStatusIcon tone="error" />
          <h1 className="font-display mb-2 text-2xl font-normal text-ink">Não foi possível confirmar</h1>
          <p className="mb-6 text-sm text-mid">{error}</p>
          <Link
            href="/cadastro"
            className="btn-primary inline-flex h-12 items-center justify-center px-8 text-[13px] font-semibold"
          >
            Tentar de novo
          </Link>
        </div>
      )}
    </div>
  );
}

export default function ConfirmarEmailPage() {
  return (
    <div className="bg-paper flex min-h-screen items-center justify-center p-6">
      <Suspense fallback={<div className="spinner-dark mx-auto" />}>
        <ConfirmContent />
      </Suspense>
    </div>
  );
}
