'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';

import { focusOnMount } from '@/lib/auth/formFocus';
import { userMessage } from '@/lib/platform/userMessage';

import { Alinhavo, EmailDito } from '../_conta/Campos';
import { Carregando } from '../_conta/Carregando';
import { Moldura } from '../_conta/Moldura';
import { guardarNomeConfirmado, nomeConfirmado } from '../_conta/nomeConfirmado';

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
        // O nome que ela deu no cadastro: a etiqueta já o recebe aqui.
        guardarNomeConfirmado(d.name);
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
      <Moldura passo="erro">
        <div role="status">
          <h1 ref={focusOnMount} tabIndex={-1} className="aut-titulo">
            Não foi possível <em>confirmar.</em>
          </h1>
          <p className="aut-apoio mt-2.5 mb-4">{erro}</p>
          <Link href="/cadastro" className="aut-botao">
            Tentar de novo
          </Link>
        </div>
      </Moldura>
    );
  }

  return (
    <Moldura passo={estado} nome={estado === 'ok' ? nomeConfirmado() : ''}>
      <div role="status">
        {email && <EmailDito email={email} rotulo="E-mail:" />}
        {estado === 'ok' ? (
          <>
            <h1 ref={focusOnMount} tabIndex={-1} className="aut-titulo">
              E-mail <em>confirmado.</em>
            </h1>
            <p className="aut-apoio mt-2.5">Agora é só criar sua senha. Levando você até lá…</p>
          </>
        ) : (
          <>
            <h1 className="aut-titulo">
              Confirmando seu <em>e-mail…</em>
            </h1>
            <div className="mt-6 flex items-center gap-4 text-[15px] text-mid">
              <Alinhavo />
              Só um instante.
            </div>
          </>
        )}
      </div>
    </Moldura>
  );
}

export default function ConfirmarEmailPage() {
  return (
    <Suspense fallback={<Carregando />}>
      <Confirmar />
    </Suspense>
  );
}
