'use client';
import { userMessage } from '@/lib/userMessage';
import { useEffect, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { BrandLogo } from '@/components/BrandLogo';
import { IconAlert } from '@/components/ui/Icon';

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
        <>
          <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center">
            <span className="spinner-dark" />
          </div>
          <h1 className="font-display mb-2 text-2xl font-normal text-ink">Confirmando seu e-mail…</h1>
          <p className="text-sm text-mid">Só um instante.</p>
        </>
      )}

      {state === 'ok' && (
        <>
          <div className="border mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full border-green-100 bg-green-50">
            <svg aria-hidden="true" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-green-500">
              <path d="M22 11.08V12a10 10 0 11-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" />
            </svg>
          </div>
          <h1 className="font-display mb-2 text-2xl font-normal text-ink">E-mail confirmado!</h1>
          <p className="text-sm text-mid">Levando você para criar sua senha…</p>
        </>
      )}

      {state === 'error' && (
        <>
          <div className="border mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full border-red-100 bg-red-50">
            <IconAlert size={40} strokeWidth={1.5} className="text-red-500" />
          </div>
          <h1 className="font-display mb-2 text-2xl font-normal text-ink">Não foi possível confirmar</h1>
          <p className="mb-6 text-sm text-mid">{error}</p>
          <Link href="/cadastro" className="btn-primary inline-flex h-12 items-center justify-center px-8 text-[13px] font-semibold">
            Tentar de novo
          </Link>
        </>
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
