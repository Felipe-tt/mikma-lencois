'use client';
import { focusOnMount } from '@/lib/auth/formFocus';
import { EMAIL_MAX } from '@/lib/validation/signup';

import { BotaoPrincipal, EmailDito, RecadoDeErro } from './Campos';
import { textoReenvio, useFluxo } from './fluxo';

/**
 * "Esqueci minha senha" no próprio fluxo (era um modal): pede o e-mail, manda
 * o link e diz sempre a mesma coisa, tenha o e-mail conta ou não. Também é
 * aberto pelo link "Criar senha nova" do e-mail de aparelho novo
 * (/entrar?esqueci=1), com a conta aberta ou não.
 */
export function PassoEsqueci({
  onEnviar,
  onVoltar,
  textoVoltar,
}: {
  onEnviar: (e: React.FormEvent) => void;
  onVoltar: () => void;
  textoVoltar: string;
}) {
  const { email, setEmail, erro, setErro, ocupado } = useFluxo();
  return (
    <>
      <h1 className="aut-titulo">
        Esqueceu a <em>senha?</em>
      </h1>
      <p id="forgot-dica" className="aut-apoio aut-secundario mt-2.5 mb-4">
        Sem problema. Mandamos um link para o seu e‑mail, e por ele você cria uma senha nova.
      </p>
      <form onSubmit={onEnviar}>
        <label htmlFor="forgot-email" className="aut-rotulo">
          Seu e-mail
        </label>
        <input
          id="forgot-email"
          name="email"
          type="email"
          required
          autoFocus
          value={email}
          onChange={e => {
            setEmail(e.target.value.replace(/\s/g, ''));
            if (erro.msg) setErro('');
          }}
          className="aut-campo"
          placeholder="nome@exemplo.com"
          autoComplete="email"
          inputMode="email"
          spellCheck={false}
          maxLength={EMAIL_MAX}
          enterKeyHint="send"
          aria-describedby="forgot-dica"
        />
        <BotaoPrincipal ocupado={ocupado} textoOcupado="Enviando…" className="mt-5">
          Enviar link
        </BotaoPrincipal>
      </form>
      {erro.msg && (
        <div className="mt-4">
          <RecadoDeErro>{erro.msg}</RecadoDeErro>
        </div>
      )}
      <button type="button" onClick={onVoltar} className="aut-link mt-5">
        {textoVoltar}
      </button>
    </>
  );
}

export function PassoEsqueciEnviado({ onReenviar, onVoltar }: { onReenviar: () => void; onVoltar: () => void }) {
  const { email, erro, ocupado, espera, reenviado } = useFluxo();
  return (
    <div role="status">
      {/* O formulário some com o foco dentro: o foco vem para o título. */}
      <h1 ref={focusOnMount} tabIndex={-1} className="aut-titulo">
        Veja seu <em>e-mail.</em>
      </h1>
      <p className="aut-apoio mt-2.5">Se este e‑mail tiver conta na Mikma, o link já está a caminho:</p>
      <EmailDito email={email.trim().toLowerCase()} rotulo="E-mail:" />
      <p className="aut-apoio">
        Abra o e‑mail e toque em <strong className="text-ink">Criar nova senha</strong>. Não chegou? Olhe em Promoções
        ou em Lixo eletrônico.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-x-6">
        <button
          type="button"
          onClick={onReenviar}
          aria-disabled={espera > 0 || ocupado || undefined}
          className="tabular-nums aut-link"
        >
          {textoReenvio(espera, ocupado, 'Reenviar link')}
        </button>
        <button type="button" onClick={onVoltar} className="aut-link">
          Voltar para entrar
        </button>
      </div>
      {erro.msg && (
        <div className="mt-4">
          <RecadoDeErro>{erro.msg}</RecadoDeErro>
        </div>
      )}
      {reenviado && <p className="aut-dica">E-mail reenviado.</p>}
    </div>
  );
}
