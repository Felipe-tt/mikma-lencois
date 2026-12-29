'use client';
import { useState, useSyncExternalStore, type InputHTMLAttributes } from 'react';

import { IconAlert } from '@/components/ui/Icon';
import { periodoDoDia, SAUDACAO, type Periodo } from '@/lib/auth/saudacao';

/**
 * Peças de formulário das telas de conta (só delas: o modal de login tem as
 * suas). Campo alto (56 px), texto de 18 px (o iPhone não dá zoom), rótulo
 * em cima, erro embaixo ligado pelo aria-describedby.
 */

const semInscricao = () => () => {};

/** "Bom dia." / "Boa tarde." / "Boa noite." pela hora do aparelho. */
export function Saudacao() {
  // No servidor (e ao hidratar) sai a frase de cada período e o CSS mostra a
  // certa pelo data-periodo que o script do layout pôs no <html>: o título é
  // o maior elemento da tela e não pode trocar de texto depois.
  const periodo = useSyncExternalStore<Periodo | null>(
    semInscricao,
    () => periodoDoDia(new Date().getHours()),
    () => null,
  );
  if (periodo) return <>{SAUDACAO[periodo]}</>;
  return (
    <>
      <span className="aut-saud" data-p="manha">
        {SAUDACAO.manha}
      </span>
      <span className="aut-saud" data-p="tarde">
        {SAUDACAO.tarde}
      </span>
      <span className="aut-saud" data-p="noite">
        {SAUDACAO.noite}
      </span>
      <span className="aut-saud" data-p="ola">
        Olá.
      </span>
    </>
  );
}

export function ErroDoCampo({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <p id={id} className="aut-erro">
      <IconAlert size={16} strokeWidth={2} className="mt-[3px] shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** Erro sem campo (rede, limite de tentativas): lido na hora pelo role="alert". */
export function RecadoDeErro({ id, campo, children }: { id?: string; campo?: boolean; children: React.ReactNode }) {
  return (
    <div id={id} role={campo ? undefined : 'alert'} className="aut-recado aut-recado-erro">
      <IconAlert size={17} strokeWidth={2} className="mt-[2px] shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

/** Espera sem prazo: um alinhavo que anda, ao lado do texto. */
export function Alinhavo() {
  return <span aria-hidden="true" className="aut-alinhavo" />;
}

/** O e-mail já digitado, com "Trocar" para voltar a ele. */
export function EmailDito({ email, rotulo, onTrocar }: { email: string; rotulo: string; onTrocar?: () => void }) {
  return (
    <div className="aut-email">
      <p className="min-w-0">
        <span className="sr-only">{rotulo} </span>
        <span className={`break-all ${onTrocar ? '' : 'font-medium'}`}>{email}</span>
      </p>
      {onTrocar && (
        <button type="button" onClick={onTrocar} className="aut-link shrink-0">
          Trocar<span className="sr-only"> o e-mail</span>
        </button>
      )}
    </div>
  );
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'>;

/** Senha com "Mostrar" em texto (e não só um olho), alvo de 44 px. */
export function CampoSenha({ id, ...props }: InputProps & { id: string }) {
  const [ver, setVer] = useState(false);
  return (
    <div className="relative">
      <input {...props} id={id} type={ver ? 'text' : 'password'} className="aut-campo pr-24" />
      <button
        type="button"
        onClick={() => setVer(v => !v)}
        aria-controls={id}
        aria-pressed={ver}
        className="aut-mostrar"
      >
        <span aria-hidden="true">{ver ? 'Ocultar' : 'Mostrar'}</span>
        <span className="sr-only">Mostrar senha</span>
      </button>
    </div>
  );
}

/** Botão principal: texto de espera na hora e o giro só depois de 300 ms. */
export function BotaoPrincipal({
  ocupado,
  bloqueado = ocupado,
  textoOcupado,
  children,
  className = '',
  ...props
}: {
  ocupado: boolean;
  /** Travado sem estar enviando (ex.: o outro botão da tela está enviando). */
  bloqueado?: boolean;
  textoOcupado: string;
  children: React.ReactNode;
  className?: string;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'children'>) {
  return (
    <button type="submit" {...props} aria-disabled={bloqueado || undefined} className={`aut-botao ${className}`}>
      {ocupado ? (
        <>
          <span className="aut-espera" aria-hidden="true" />
          {textoOcupado}
        </>
      ) : (
        children
      )}
    </button>
  );
}
