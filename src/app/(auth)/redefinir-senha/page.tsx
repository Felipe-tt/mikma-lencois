'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';

import { focusField, focusOnMount } from '@/lib/auth/formFocus';
import { rememberLoginTicket } from '@/lib/auth/loginTicket.client';
import { userMessage } from '@/lib/platform/userMessage';
import { PASSWORD_MAX, PASSWORD_MIN } from '@/lib/validation/password';

import { entrarComSenha } from '../_conta/acoes';
import { Aguarda, BotaoPrincipal, CampoSenha, EmailDito, ErroDoCampo, RecadoDeErro } from '../_conta/Campos';
import { Carregando } from '../_conta/Carregando';
import { ForcaSenha } from '../_conta/ForcaSenha';
import { LinkParaLoja } from '../_conta/LinkParaLoja';
import { Moldura } from '../_conta/Moldura';
import { SemResposta } from '../_conta/SemResposta';
import { chamaLink, TenteDeNovo } from '../_conta/tenteDeNovo';

type Estado = 'conferindo' | 'sem-resposta' | 'pronto-para-digitar' | 'invalido' | 'salva';

/**
 * Senha nova pelo link do e-mail. Confere o link ao abrir (sem a pessoa
 * digitar nada), pede a senha uma vez só, com "Mostrar" e a força, e já
 * entra na conta com ela. Link vencido ou já usado leva a pedir outro.
 */
function Redefinir() {
  const params = useSearchParams();
  const email = params.get('email') ?? '';
  const token = params.get('token') ?? '';

  const [estado, setEstado] = useState<Estado>('conferindo');
  const [motivo, setMotivo] = useState('');
  const [vez, setVez] = useState(0);
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  // Erro do campo (senha recusada): vai no aria-describedby e leva o foco.
  // Sem campo (link vencido, sem internet), o recado é um alerta.
  const [noCampo, setNoCampo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [entrou, setEntrou] = useState(false);
  const enviando = useRef(false);
  // Um envio sem resposta pode ter salvado a senha e gasto o link.
  const semResposta = useRef(false);

  // Sem os parâmetros (acesso direto): volta para entrar. Navegação inteira,
  // como antes: com router.replace na carga ficavam dois <title> no <head>.
  useEffect(() => {
    if (!email || !token) window.location.replace('/entrar');
  }, [email, token]);

  useEffect(() => {
    if (!email || !token) return;
    let vivo = true;
    chamaLink(`/api/auth/reset-password?email=${encodeURIComponent(email)}&token=${encodeURIComponent(token)}`)
      .then(() => {
        if (vivo) setEstado('pronto-para-digitar');
      })
      .catch((err: unknown) => {
        if (!vivo) return;
        setMotivo(userMessage(err, 'Link inválido ou expirado.'));
        setEstado(err instanceof TenteDeNovo ? 'sem-resposta' : 'invalido');
      });
    return () => {
      vivo = false;
    };
  }, [email, token, vez]);

  function erroNoCampo(msg: string) {
    setErro(msg);
    setNoCampo(true);
    focusField('nova-senha');
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (enviando.current) return;
    setErro('');
    setNoCampo(false);
    if (senha.length < PASSWORD_MIN) {
      erroNoCampo(`A senha precisa ter pelo menos ${PASSWORD_MIN} caracteres.`);
      return;
    }
    enviando.current = true;
    setOcupado(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, token, newPassword: senha }),
      }).catch((err: unknown) => {
        semResposta.current = true;
        throw err;
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Link vencido ou já usado não é culpa da senha. O resto que volta
        // com 400 é a senha recusada (fraca ou vazada): erro no campo.
        const msg = userMessage(d.error, 'Não foi possível salvar a senha nova. Tente de novo.');
        if (res.status === 400 && !/link|dados/i.test(msg)) {
          erroNoCampo(msg);
          return;
        }
        if (res.status >= 500) semResposta.current = true;
        if (res.status === 400 && semResposta.current) {
          const jaValia = await entrarComSenha(email, senha).then(
            () => true,
            () => false,
          );
          if (jaValia) {
            setEntrou(true);
            setEstado('salva');
            return;
          }
          throw new Error('A senha nova pode já estar salva. Tente entrar com ela ou peça outro link.');
        }
        throw new Error(msg);
      }
      rememberLoginTicket(d.ticket);
      // A pessoa acabou de criar esta senha: entra direto com ela. Se falhar,
      // a troca já valeu e ela entra pela tela de login.
      try {
        await entrarComSenha(email, senha);
        setEntrou(true);
      } catch (loginErr) {
        console.error('[redefinir-senha] login automático falhou', loginErr);
      }
      setEstado('salva');
    } catch (err: unknown) {
      setErro(userMessage(err, 'Não foi possível salvar a senha nova. Tente de novo.'));
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
  }

  if (estado === 'conferindo') {
    return (
      <Moldura passo={estado}>
        <div role="status" className="flex items-center gap-4 text-[15px] text-mid">
          <Aguarda />
          Conferindo o link…
        </div>
      </Moldura>
    );
  }

  if (estado === 'sem-resposta') {
    return (
      <Moldura passo={estado}>
        <SemResposta
          texto={motivo}
          onTentar={() => {
            setEstado('conferindo');
            setVez(n => n + 1);
          }}
        />
      </Moldura>
    );
  }

  if (estado === 'invalido') {
    return (
      <Moldura passo={estado}>
        <div role="alert">
          <h1 ref={focusOnMount} tabIndex={-1} className="aut-titulo">
            Este link já não <em>vale.</em>
          </h1>
          {/* O servidor às vezes devolve só "Link inválido": não repete o título. */}
          {!/^link inválido\.?$/i.test(motivo.trim()) && <p className="aut-apoio mt-2.5">{motivo}</p>}
          <p className="aut-apoio mt-2.5 mb-4">
            Peça um link novo: ele vale por pouco tempo e só o último enviado funciona.
          </p>
          <Link href="/entrar?esqueci=1" className="aut-botao">
            Pedir um link novo
          </Link>
          <Link href="/entrar" className="aut-link mt-5">
            Voltar para o login
          </Link>
        </div>
      </Moldura>
    );
  }

  if (estado === 'salva') {
    return (
      <Moldura passo={estado}>
        <div role="status">
          <h1 ref={focusOnMount} tabIndex={-1} className="aut-titulo">
            Senha nova <em>salva.</em>
          </h1>
          <p className="aut-apoio mt-2.5">
            {entrou ? 'Ela já vale, e você já está na sua conta.' : 'Ela já vale. Entre com ela.'}
          </p>
        </div>
        {entrou ? (
          <LinkParaLoja ida href="/" className="aut-botao mt-7">
            Ir para a loja
          </LinkParaLoja>
        ) : (
          <Link href="/entrar" className="aut-botao mt-7">
            Entrar
          </Link>
        )}
      </Moldura>
    );
  }

  return (
    <Moldura passo={estado}>
      <EmailDito email={email} rotulo="Conta:" />
      <h1 className="aut-titulo">
        Crie uma senha <em>nova.</em>
      </h1>
      <p className="aut-apoio aut-secundario mt-2.5 mb-4">Depois de salvar, você já entra com ela.</p>

      <form onSubmit={salvar} noValidate className="flex flex-col gap-5">
        {/* O e-mail vai junto: o gerenciador de senhas salva na conta certa. */}
        <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
        <div>
          <label htmlFor="nova-senha" className="aut-rotulo">
            Nova senha
          </label>
          <CampoSenha
            id="nova-senha"
            name="new-password"
            autoFocus
            value={senha}
            onChange={e => {
              setSenha(e.target.value);
              if (erro) {
                setErro('');
                setNoCampo(false);
              }
            }}
            autoComplete="new-password"
            maxLength={PASSWORD_MAX}
            enterKeyHint="done"
            aria-invalid={noCampo}
            aria-describedby={noCampo ? 'nova-senha-erro' : 'forca-nova-senha'}
          />
          {noCampo ? (
            <ErroDoCampo id="nova-senha-erro">{erro}</ErroDoCampo>
          ) : (
            <ForcaSenha id="forca-nova-senha" senha={senha} email={email} />
          )}
        </div>
        <BotaoPrincipal ocupado={ocupado} textoOcupado="Salvando…">
          Salvar nova senha
        </BotaoPrincipal>
      </form>

      {erro && !noCampo && (
        <div className="mt-4">
          <RecadoDeErro id="nova-senha-erro">{erro}</RecadoDeErro>
        </div>
      )}

      <p className="mt-4 text-[15px] text-mid">
        Lembrou a senha?{' '}
        <Link href="/entrar" className="aut-link">
          Entrar
        </Link>
      </p>
    </Moldura>
  );
}

export default function RedefinirSenhaPage() {
  return (
    <Suspense fallback={<Carregando />}>
      <Redefinir />
    </Suspense>
  );
}
