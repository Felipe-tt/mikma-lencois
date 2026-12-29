'use client';
import Link from 'next/link';
import { useState } from 'react';

import { suggestEmailFix } from '@/lib/validation/emailTypo';
import { EMAIL_MAX } from '@/lib/validation/signup';

import { BotaoPrincipal, CampoSenha, ErroDoCampo, RecadoDeErro, Saudacao } from './Campos';
import { EtiquetaEmail } from './Etiqueta';
import { useFluxo } from './fluxo';
import { BotaoGoogle, BotaoPasskey } from './OutrasFormas';

/** Sugestão de erro de digitação no domínio: "Você quis dizer maria@gmail.com?" (toque troca). */
export function SugestaoDeEmail({ email, onUsar }: { email: string; onUsar: (v: string) => void }) {
  const sugestao = suggestEmailFix(email);
  if (!sugestao) return null;
  return (
    <p className="aut-dica">
      Você quis dizer{' '}
      <button type="button" onClick={() => onUsar(sugestao)} className="aut-link min-h-0! py-2">
        {sugestao}
      </button>
      ?
    </p>
  );
}

export function OuOutrasFormas({ comPasskey }: { comPasskey: boolean }) {
  const { setErro, setContaNova } = useFluxo();
  return (
    <>
      <p className="aut-ou mt-9 mb-5">ou</p>
      <div className="flex flex-col gap-3">
        <BotaoGoogle onError={setErro} onEntrou={setContaNova} />
        {comPasskey && <BotaoPasskey onError={setErro} />}
      </div>
    </>
  );
}

/** Passo 1: só o e-mail. Quem tem passkey já entra aqui, pelo preenchimento automático. */
export function PassoEmail({
  motivo,
  semConta,
  onContinuar,
}: {
  motivo: string | null;
  /** De onde a pessoa veio, quando dá para comprar sem conta (carrinho, checkout). */
  semConta: string | null;
  onContinuar: (e: React.FormEvent) => void;
}) {
  const { email, setEmail, erro, setErro, ocupado } = useFluxo();
  const [sugerir, setSugerir] = useState(false);
  // E-mail com cara de erro de digitação ("gmail.con"): o primeiro Continuar
  // mostra a sugestão e para; o segundo segue com o que foi digitado. Nada
  // aparece ao sair do campo: empurraria o botão para baixo do dedo no meio
  // do toque.
  const [conferido, setConferido] = useState('');
  const noCampo = erro.campo === 'login-email';
  const enviar = (e: React.FormEvent) => {
    if (suggestEmailFix(email) && conferido !== email) {
      e.preventDefault();
      setSugerir(true);
      setConferido(email);
      return;
    }
    onContinuar(e);
  };
  return (
    <>
      {motivo && <p className="mb-4 text-[15px] font-medium text-clay">{motivo}</p>}
      <h1 className="aut-titulo">
        <Saudacao />
        <br />
        Entre ou crie <em>sua conta.</em>
      </h1>
      <p id="login-email-dica" className="aut-apoio mt-4 mb-8">
        Comece pelo seu e‑mail. Se for a primeira vez, a conta é criada em seguida.
      </p>

      {/* Campos sem name: um Enter antes de hidratar enviaria o formulário
          por GET, e o e-mail iria parar na URL (e nos logs). */}
      <form onSubmit={enviar} noValidate>
        <label htmlFor="login-email" className="aut-rotulo">
          Seu e-mail
        </label>
        <input
          id="login-email"
          type="email"
          required
          autoFocus
          value={email}
          onChange={e => {
            setEmail(e.target.value.replace(/\s/g, ''));
            if (erro.msg) setErro('');
          }}
          className="aut-campo aut-campo-email"
          placeholder="nome@exemplo.com"
          autoComplete="username webauthn"
          inputMode="email"
          spellCheck={false}
          maxLength={EMAIL_MAX}
          enterKeyHint="next"
          aria-invalid={noCampo}
          aria-describedby={noCampo ? 'login-erro' : 'login-email-dica'}
        />
        {noCampo && <ErroDoCampo id="login-erro">{erro.msg}</ErroDoCampo>}
        <div aria-live="polite">{sugerir && !noCampo && <SugestaoDeEmail email={email} onUsar={setEmail} />}</div>
        <BotaoPrincipal ocupado={ocupado} textoOcupado="Um instante…" className="mt-5">
          Continuar
        </BotaoPrincipal>
      </form>

      {erro.msg && !erro.campo && (
        <div className="mt-4">
          <RecadoDeErro id="login-erro">{erro.msg}</RecadoDeErro>
        </div>
      )}

      {semConta && (
        <p className="mt-6 text-[15px] text-mid">
          Prefere não criar conta?{' '}
          <Link href={semConta} className="aut-link">
            Comprar sem cadastro
          </Link>
        </p>
      )}

      <OuOutrasFormas comPasskey />
    </>
  );
}

/** Passo 2: a senha, ou "criar conta com este e-mail". A tela é a mesma tenha o e-mail conta ou não. */
export function PassoSenha({
  senha,
  setSenha,
  falhas,
  onEntrar,
  onCriarConta,
  onEsqueci,
}: {
  senha: string;
  setSenha: (v: string) => void;
  falhas: number;
  onEntrar: (e: React.FormEvent) => void;
  onCriarConta: () => void;
  onEsqueci: () => void;
}) {
  const { email, erro, setErro, ocupado, ir } = useFluxo();
  const noCampo = erro.campo === 'login-senha';
  return (
    <>
      <EtiquetaEmail email={email} rotulo="Entrando como" onTrocar={() => ir('email', 'volta')} />
      <h1 className="aut-titulo">
        Digite sua <em>senha.</em>
      </h1>

      <form onSubmit={onEntrar} className="mt-8">
        {/* O e-mail vai junto, para o gerenciador de senhas salvar na conta certa. */}
        <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
        <div className="mb-2 flex items-end justify-between gap-3">
          <label htmlFor="login-senha" className="aut-rotulo mb-0!">
            Sua senha
          </label>
          <button type="button" onClick={onEsqueci} className="aut-link -my-2 text-[14px]">
            Esqueci minha senha
          </button>
        </div>
        <CampoSenha
          id="login-senha"
          name="password"
          required
          autoFocus
          value={senha}
          onChange={e => {
            setSenha(e.target.value);
            if (erro.msg) setErro('');
          }}
          autoComplete="current-password"
          enterKeyHint="go"
          aria-invalid={noCampo}
          aria-describedby={noCampo ? 'login-erro' : undefined}
        />
        {noCampo && <ErroDoCampo id="login-erro">{erro.msg}</ErroDoCampo>}
        <BotaoPrincipal ocupado={ocupado} textoOcupado="Entrando…" className="mt-5">
          Entrar
        </BotaoPrincipal>
      </form>

      {erro.msg && !erro.campo && (
        <div className="mt-4">
          <RecadoDeErro id="login-erro">{erro.msg}</RecadoDeErro>
        </div>
      )}

      {/* Errou duas vezes: o caminho do link fica à vista, não só o erro de novo. */}
      {falhas >= 2 && (
        <div className="aut-recado aut-recado-aviso mt-4 flex-col gap-1!">
          <p>Não lembra a senha? Mandamos um link para você criar outra.</p>
          <button type="button" onClick={onEsqueci} className="aut-link self-start">
            Receber o link por e-mail
          </button>
        </div>
      )}

      <p className="aut-ou mt-9 mb-5">ou</p>
      <p className="mb-3 text-[15px] text-mid">É a sua primeira vez aqui?</p>
      <button type="button" onClick={onCriarConta} className="aut-botao aut-botao-claro">
        Criar conta com este e-mail
      </button>
    </>
  );
}
