'use client';
import Link from 'next/link';

import { focusOnMount } from '@/lib/auth/formFocus';
import { PASSWORD_MAX } from '@/lib/validation/password';
import { EMAIL_MAX, NAME_MAX, stripNameChars, validateEmail, validateName } from '@/lib/validation/signup';

import { BotaoPrincipal, CampoSenha, EmailDito, ErroDoCampo, RecadoDeErro } from './Campos';
import { textoReenvio, useFluxo } from './fluxo';
import { ForcaSenha } from './ForcaSenha';
import { OuOutrasFormas, SugestaoDeEmail } from './PassosEntrar';

export type ErrosDeCampo = Record<string, string>;

/**
 * Criar conta: só o nome (o e-mail já veio do passo 1) ou, aberto direto
 * em /cadastro, nome e e-mail. Depois vai um link de confirmação. Telefone
 * e CPF ficam para o checkout, onde fazem sentido (entrega e nota fiscal).
 */
export function PassoNome({
  nome,
  setNome,
  pedirEmail,
  erros,
  setErros,
  onAviso,
  onEnviar,
  onEntrar,
}: {
  nome: string;
  setNome: (v: string) => void;
  /** Aberto em /cadastro: o e-mail ainda não foi digitado. */
  pedirEmail: boolean;
  erros: ErrosDeCampo;
  setErros: (f: (e: ErrosDeCampo) => ErrosDeCampo) => void;
  /** Erro que aparece ao sair do campo: lido uma vez, pela região educada do fluxo. */
  onAviso: (msg: string) => void;
  onEnviar: (e: React.FormEvent) => void;
  onEntrar: () => void;
}) {
  const { email, setEmail, erro, ocupado, ir } = useFluxo();
  const limpar = (campo: string) => erros[campo] && setErros(e => ({ ...e, [campo]: '' }));
  const aoSair = (campo: string, r: { ok: boolean; error?: string }) => {
    setErros(e => ({ ...e, [campo]: r.ok ? '' : (r.error ?? '') }));
    onAviso(r.ok ? '' : (r.error ?? ''));
  };
  return (
    <>
      {!pedirEmail && <EmailDito email={email} rotulo="Conta para" onTrocar={() => ir('email')} />}
      <h1 className="aut-titulo">
        {pedirEmail ? (
          <>
            Crie sua <em>conta.</em>
          </>
        ) : (
          <>
            Prazer! Como você <em>se chama?</em>
          </>
        )}
      </h1>
      <p className="aut-apoio aut-secundario mt-2.5 mb-4">
        {pedirEmail
          ? 'Leva um minuto. Depois é só confirmar pelo e‑mail e criar sua senha.'
          : 'Depois mandamos um e‑mail para confirmar que ele é seu.'}
      </p>

      {/* Sem name nos campos: antes de hidratar, o Enter mandaria nome e
          e-mail para a URL (GET). */}
      <form onSubmit={onEnviar} noValidate className="flex flex-col gap-5">
        <div>
          <label htmlFor="cad-nome" className="aut-rotulo">
            Nome e sobrenome
          </label>
          <input
            id="cad-nome"
            type="text"
            autoFocus
            value={nome}
            onChange={e => {
              setNome(stripNameChars(e.target.value));
              limpar('name');
            }}
            onBlur={() => nome && aoSair('name', validateName(nome))}
            className="aut-campo"
            placeholder="Maria da Silva"
            autoComplete="name"
            autoCapitalize="words"
            maxLength={NAME_MAX}
            spellCheck={false}
            enterKeyHint={pedirEmail ? 'next' : 'send'}
            aria-invalid={!!erros.name}
            aria-describedby={erros.name ? 'err-name' : undefined}
          />
          {erros.name && <ErroDoCampo id="err-name">{erros.name}</ErroDoCampo>}
        </div>
        {pedirEmail && (
          <div>
            <label htmlFor="cad-email" className="aut-rotulo">
              Seu e-mail
            </label>
            <input
              id="cad-email"
              type="email"
              value={email}
              onChange={e => {
                setEmail(e.target.value.replace(/\s/g, ''));
                limpar('email');
              }}
              onBlur={() => email && aoSair('email', validateEmail(email))}
              className="aut-campo"
              placeholder="nome@exemplo.com"
              autoComplete="email"
              inputMode="email"
              spellCheck={false}
              maxLength={EMAIL_MAX}
              enterKeyHint="send"
              aria-invalid={!!erros.email}
              aria-describedby={erros.email ? 'err-email' : undefined}
            />
            {erros.email ? (
              <ErroDoCampo id="err-email">{erros.email}</ErroDoCampo>
            ) : (
              <SugestaoDeEmail email={email} onUsar={setEmail} />
            )}
          </div>
        )}
        <BotaoPrincipal ocupado={ocupado} textoOcupado="Enviando…">
          Continuar
        </BotaoPrincipal>
      </form>

      {erro.msg && (
        <div className="mt-4">
          <RecadoDeErro>{erro.msg}</RecadoDeErro>
        </div>
      )}

      {pedirEmail && (
        <>
          <OuOutrasFormas comPasskey={false} />
          <p className="mt-4 text-center text-[15px] text-mid lg:text-left">
            Já tem conta?{' '}
            <button type="button" onClick={onEntrar} className="aut-link aut-link-no-texto">
              Entrar
            </button>
          </p>
        </>
      )}
    </>
  );
}

/** Link de confirmação enviado: o que fazer agora, e onde procurar se não chegar. */
export function PassoEnviado({ onReenviar, onOutroEmail }: { onReenviar: () => void; onOutroEmail: () => void }) {
  const { email, erro, ocupado, espera, reenviado } = useFluxo();
  return (
    <>
      <h1 ref={focusOnMount} tabIndex={-1} className="aut-titulo">
        Veja seu <em>e-mail.</em>
      </h1>
      <p className="aut-apoio mt-2.5">Mandamos um link de confirmação para:</p>
      <EmailDito email={email} rotulo="E-mail:" />
      <p className="aut-apoio">
        Abra o e‑mail e toque em <strong className="text-ink">Confirmar meu e-mail</strong>. O link vale por 15 minutos.
        Se este e‑mail já tiver conta, a mensagem explica como entrar.
      </p>
      <p className="aut-dica mt-4">
        Não chegou em 2 minutos? Olhe em Promoções (Gmail) ou em Lixo eletrônico (Hotmail e Outlook).
      </p>

      {erro.msg && (
        <div className="mt-4">
          <RecadoDeErro>{erro.msg}</RecadoDeErro>
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-x-6">
        <button
          type="button"
          onClick={onReenviar}
          aria-disabled={espera > 0 || ocupado || undefined}
          className="tabular-nums aut-link"
        >
          {textoReenvio(espera, ocupado, 'Enviar de novo')}
        </button>
        <button type="button" onClick={onOutroEmail} className="aut-link">
          Usar outro e-mail
        </button>
      </div>
      {reenviado && (
        <p role="status" className="aut-dica">
          E-mail enviado de novo.
        </p>
      )}
    </>
  );
}

/** Volta do link do e-mail: só a senha (uma vez, com "Mostrar") e o aceite. */
export function PassoCriarSenha({
  senha,
  setSenha,
  lgpd,
  setLgpd,
  erros,
  setErros,
  onCriar,
}: {
  senha: string;
  setSenha: (v: string) => void;
  lgpd: boolean;
  setLgpd: (v: boolean) => void;
  erros: ErrosDeCampo;
  setErros: (f: (e: ErrosDeCampo) => ErrosDeCampo) => void;
  onCriar: (e: React.FormEvent) => void;
}) {
  const { email, erro, ocupado } = useFluxo();
  return (
    <>
      <p className="aut-secundario mb-2 flex items-center gap-2 text-[15px] font-medium text-ink">
        <svg viewBox="0 0 20 20" className="h-5 w-5 text-clay" aria-hidden="true">
          <circle cx="10" cy="10" r="9" fill="none" stroke="currentColor" strokeWidth="1.4" strokeDasharray="3 2.4" />
          <path
            d="M6 10.4l2.6 2.6L14.2 7.4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
        E-mail confirmado
      </p>
      <h1 className="aut-titulo">
        Agora, sua <em>senha.</em>
      </h1>
      <p className="aut-apoio aut-secundario mt-2.5">É a última etapa. A conta é deste e‑mail:</p>
      <EmailDito email={email} rotulo="Conta:" />

      <form onSubmit={onCriar} noValidate className="flex flex-col gap-6">
        <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
        <div>
          <label htmlFor="cad-senha" className="aut-rotulo">
            Crie uma senha
          </label>
          <CampoSenha
            id="cad-senha"
            name="new-password"
            autoFocus
            value={senha}
            onChange={e => {
              setSenha(e.target.value);
              if (erros.password) setErros(x => ({ ...x, password: '' }));
            }}
            autoComplete="new-password"
            maxLength={PASSWORD_MAX}
            enterKeyHint="done"
            aria-invalid={!!erros.password}
            aria-describedby={erros.password ? 'err-password' : 'forca-senha'}
          />
          {erros.password ? (
            <ErroDoCampo id="err-password">{erros.password}</ErroDoCampo>
          ) : (
            <ForcaSenha id="forca-senha" senha={senha} email={email} />
          )}
        </div>

        <div>
          <label className="flex min-h-11 cursor-pointer items-start gap-3">
            <input
              id="cad-lgpd"
              type="checkbox"
              className="peer sr-only"
              checked={lgpd}
              onChange={e => {
                setLgpd(e.target.checked);
                if (erros.lgpd) setErros(x => ({ ...x, lgpd: '' }));
              }}
              aria-invalid={!!erros.lgpd}
              aria-describedby={erros.lgpd ? 'err-lgpd' : undefined}
            />
            <span aria-hidden="true" className="aut-caixa mt-px">
              <svg width="13" height="13" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.2">
                <polyline points="2 6.2 5 9 10 3" />
              </svg>
            </span>
            <span className="text-[15px] leading-relaxed text-mid">
              Li e aceito os{' '}
              <Link href="/termos" className="aut-link aut-link-no-texto" target="_blank" rel="noopener noreferrer">
                Termos de Uso
              </Link>{' '}
              e a{' '}
              <Link
                href="/privacidade"
                className="aut-link aut-link-no-texto"
                target="_blank"
                rel="noopener noreferrer"
              >
                Política de Privacidade
              </Link>
              .
            </span>
          </label>
          {erros.lgpd && <ErroDoCampo id="err-lgpd">{erros.lgpd}</ErroDoCampo>}
        </div>

        <BotaoPrincipal ocupado={ocupado} textoOcupado="Criando sua conta…">
          Criar minha conta
        </BotaoPrincipal>
      </form>

      {erro.msg && (
        <div className="mt-4">
          <RecadoDeErro>{erro.msg}</RecadoDeErro>
        </div>
      )}
    </>
  );
}
