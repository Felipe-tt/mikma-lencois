'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useRef, useState, Suspense } from 'react';

import { userMessage } from '@/lib/platform/userMessage';

import { BotaoPrincipal, EmailDito, RecadoDeErro } from '../_conta/Campos';
import { Carregando } from '../_conta/Carregando';
import { Moldura } from '../_conta/Moldura';
import { chamaLink, TenteDeNovo } from '../_conta/tenteDeNovo';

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
    setError('');
    setBusy(action);
    try {
      const d = await chamaLink(
        action === 'confirm' ? '/api/auth/login-confirm-challenge' : '/api/auth/login-deny-challenge',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, token }),
        },
      );
      if (action === 'deny') {
        setResetUrl(typeof d.reset === 'string' && d.reset.startsWith('/redefinir-senha?') ? d.reset : '');
        setState('denied');
      } else {
        setState('ok');
      }
    } catch (err: unknown) {
      // Sem resposta não é link ruim: a pergunta fica, com os botões.
      if (!(err instanceof TenteDeNovo)) setState('error');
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

  if (state === 'ask') {
    return (
      <Moldura passo={state}>
        <EmailDito email={email} rotulo="Conta:" />
        <h1 className="aut-titulo">
          {denyFirst ? (
            <>
              Bloquear esta <em>tentativa?</em>
            </>
          ) : (
            <>
              Foi você que tentou <em>entrar?</em>
            </>
          )}
        </h1>
        <p className="aut-apoio mt-2.5 mb-4">
          {denyFirst
            ? 'Quem tentou entrar nesta conta sabe a sua senha. Bloqueie a tentativa e crie uma senha nova agora.'
            : 'Alguém digitou a senha certa desta conta. No e‑mail estão o horário, o aparelho e de onde foi.'}
        </p>
        <div className="flex flex-col gap-3" aria-busy={busy !== null}>
          {denyFirst ? (
            <>
              <BotaoPrincipal
                type="button"
                onClick={() => send('deny')}
                ocupado={busy === 'deny'}
                bloqueado={busy !== null}
                textoOcupado="Bloqueando…"
              >
                Bloquear e criar senha nova
              </BotaoPrincipal>
              <button
                type="button"
                onClick={() => send('confirm')}
                aria-disabled={busy !== null || undefined}
                className="aut-link mt-2 self-start"
              >
                {busy === 'confirm' ? 'Confirmando…' : 'Na verdade fui eu, confirmar'}
              </button>
            </>
          ) : (
            <>
              <BotaoPrincipal
                type="button"
                onClick={() => send('confirm')}
                ocupado={busy === 'confirm'}
                bloqueado={busy !== null}
                textoOcupado="Confirmando…"
              >
                Sim, fui eu
              </BotaoPrincipal>
              <button
                type="button"
                onClick={() => send('deny')}
                aria-disabled={busy !== null || undefined}
                className="aut-botao aut-botao-claro"
              >
                {busy === 'deny' ? 'Bloqueando…' : 'Não fui eu'}
              </button>
            </>
          )}
          {error && <RecadoDeErro>{error}</RecadoDeErro>}
        </div>
      </Moldura>
    );
  }

  if (state === 'ok') {
    return (
      <Moldura passo={state}>
        <div role="status">
          <h1 ref={focusResult} tabIndex={-1} aria-describedby="confirmar-resultado" className="aut-titulo">
            Login <em>confirmado!</em>
          </h1>
          <p id="confirmar-resultado" className="aut-apoio mt-2.5">
            Pode fechar esta aba e voltar para a tela onde você digitou a senha: ela continua sozinha em alguns
            segundos.
          </p>
        </div>
      </Moldura>
    );
  }

  if (state === 'denied') {
    return (
      <Moldura passo={state}>
        <div role="status">
          <h1 ref={focusResult} tabIndex={-1} aria-describedby="confirmar-resultado" className="aut-titulo">
            Tentativa <em>bloqueada</em>
          </h1>
          <p id="confirmar-resultado" className="aut-apoio mt-2.5 mb-4">
            Essa entrada não acontece mais. Mas quem tentou sabe a sua senha: crie uma nova agora. Com a senha nova,
            todos os aparelhos conectados à conta saem.
          </p>
          {resetUrl ? (
            <Link href={resetUrl} className="aut-botao">
              Criar senha nova
            </Link>
          ) : (
            <>
              <p className="aut-apoio mb-6">Na tela de login, use &quot;Esqueci minha senha&quot;.</p>
              <Link href="/entrar" className="aut-botao">
                Ir para o login
              </Link>
            </>
          )}
        </div>
      </Moldura>
    );
  }

  return (
    <Moldura passo={state}>
      <div role="status">
        <h1 ref={focusResult} tabIndex={-1} aria-describedby="confirmar-resultado" className="aut-titulo">
          Não foi possível <em>concluir</em>
        </h1>
        <p id="confirmar-resultado" className="aut-apoio mt-2.5 mb-4">
          {error}
        </p>
        <Link href="/entrar" className="aut-botao">
          Voltar para o login
        </Link>
      </div>
    </Moldura>
  );
}

export default function ConfirmarLoginPage() {
  return (
    <Suspense fallback={<Carregando />}>
      <ConfirmContent />
    </Suspense>
  );
}
