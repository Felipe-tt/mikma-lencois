'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';

import { focusOnMount } from '@/lib/auth/formFocus';
import { userMessage } from '@/lib/platform/userMessage';

import { EtiquetaEmail } from '../_conta/Etiqueta';
import { Moldura } from '../_conta/Moldura';

/**
 * Volta do link "Confirmar meu e-mail": confere sozinha, sem a pessoa
 * digitar nada, e segue para a senha do cadastro.
 */
function Confirmar() {
  const router = useRouter();
  const params = useSearchParams();
  const email = params.get('email') ?? '';
  const token = params.get('token') ?? '';

  const incompleto = !email || !token;
  const [resultado, setResultado] = useState<'conferindo' | 'ok' | 'erro'>('conferindo');
  const [erroDoServidor, setErro] = useState('');
  const estado = incompleto ? 'erro' : resultado;
  const erro = incompleto ? 'O link veio incompleto. Peça um novo e-mail de confirmação.' : erroDoServidor;

  useEffect(() => {
    if (incompleto) return;
    let vivo = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    fetch('/api/auth/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, token }),
    })
      .then(async res => {
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error);
        if (!vivo) return;
        setResultado('ok');
        // Uma pausa curta para ver a confirmação; depois, a senha.
        t = setTimeout(() => {
          router.push(`/cadastro?step=password&email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}`);
        }, 1200);
      })
      .catch((err: unknown) => {
        if (!vivo) return;
        setResultado('erro');
        setErro(userMessage(err, 'Não foi possível confirmar seu e-mail.'));
      });
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [email, token, incompleto, router]);

  if (estado === 'erro') {
    return (
      <div role="status">
        <h1 ref={focusOnMount} tabIndex={-1} className="aut-titulo">
          Não foi possível <em>confirmar.</em>
        </h1>
        <p className="aut-apoio mt-4 mb-8">{erro}</p>
        <Link href="/cadastro" className="aut-botao">
          Tentar de novo
        </Link>
      </div>
    );
  }

  return (
    <div role="status">
      {email && <EtiquetaEmail email={email} rotulo="E-mail:" />}
      {estado === 'ok' ? (
        <>
          <h1 ref={focusOnMount} tabIndex={-1} className="aut-titulo">
            E-mail <em>confirmado.</em>
          </h1>
          <p className="aut-apoio mt-4">Agora é só criar sua senha. Levando você até lá…</p>
        </>
      ) : (
        <>
          <h1 className="aut-titulo">
            Confirmando seu <em>e-mail…</em>
          </h1>
          <div className="mt-6 flex items-center gap-4 text-[15px] text-mid">
            <svg aria-hidden="true" className="aut-costura aut-alinhavo w-16 shrink-0" height="2">
              <line x1="0" y1="1" x2="100%" y2="1" />
            </svg>
            Só um instante.
          </div>
        </>
      )}
    </div>
  );
}

export default function ConfirmarEmailPage() {
  return (
    <Moldura>
      <Suspense>
        <Confirmar />
      </Suspense>
    </Moldura>
  );
}
