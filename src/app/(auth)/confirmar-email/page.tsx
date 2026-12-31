'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';

import { focusOnMount } from '@/lib/auth/formFocus';
import { userMessage } from '@/lib/platform/userMessage';

import { Aguarda, EmailDito } from '../_conta/Campos';
import { Carregando } from '../_conta/Carregando';
import { Moldura } from '../_conta/Moldura';
import { SemResposta } from '../_conta/SemResposta';
import { chamaLink, TenteDeNovo } from '../_conta/tenteDeNovo';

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
  const [resultado, setResultado] = useState<'conferindo' | 'sem-resposta' | 'erro'>('conferindo');
  const [erroDoServidor, setErro] = useState('');
  const [vez, setVez] = useState(0);
  const estado = incompleto ? 'erro' : resultado;
  const erro = incompleto ? 'O link veio incompleto. Peça um novo e-mail de confirmação.' : erroDoServidor;

  useEffect(() => {
    if (incompleto) return;
    let vivo = true;
    chamaLink('/api/auth/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, token }),
    })
      .then(() => {
        if (!vivo) return;
        // Direto para a senha: é lá que aparece "E-mail confirmado".
        router.push(`/cadastro?step=password&email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}`);
      })
      .catch((err: unknown) => {
        if (!vivo) return;
        setResultado(err instanceof TenteDeNovo ? 'sem-resposta' : 'erro');
        setErro(userMessage(err, 'Não foi possível confirmar seu e-mail.'));
      });
    return () => {
      vivo = false;
    };
  }, [email, token, incompleto, router, vez]);

  if (estado === 'sem-resposta') {
    return (
      <Moldura passo={estado}>
        <SemResposta
          texto={erro}
          onTentar={() => {
            setResultado('conferindo');
            setVez(n => n + 1);
          }}
        />
      </Moldura>
    );
  }

  if (estado === 'erro') {
    return (
      <Moldura passo="erro">
        <div role="status">
          <h1 ref={focusOnMount} tabIndex={-1} className="aut-titulo">
            Não foi possível <em>confirmar.</em>
          </h1>
          <p className="aut-apoio mt-2.5 mb-4">{erro}</p>
          <Link href="/cadastro" className="aut-botao">
            Pedir outro e-mail
          </Link>
        </div>
      </Moldura>
    );
  }

  return (
    <Moldura passo={estado}>
      <div role="status">
        {email && <EmailDito email={email} rotulo="E-mail:" />}
        <h1 className="aut-titulo">
          Confirmando seu <em>e-mail…</em>
        </h1>
        <div className="mt-6 flex items-center gap-4 text-[15px] text-mid">
          <Aguarda />
          Só um instante.
        </div>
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
