'use client';
import { useCallback } from 'react';

import { focusOnMount } from '@/lib/auth/formFocus';
import { useLoginChallengePoll } from '@/lib/hooks/useLoginChallengePoll';

import { Alinhavo, EmailDito } from './Campos';
import { useFluxo } from './fluxo';

/**
 * Login pedindo confirmação pelo e-mail (reCAPTCHA desconfiado, aparelho
 * novo): espera o clique no link e continua sozinha (useLoginChallengePoll,
 * a mesma espera do modal). Carregado só quando precisa: o polling termina o
 * login pelo SDK do Firebase, que a tela de entrar não baixa de cara.
 */
export default function Esperando({
  senha,
  onVencido,
  onCancelar,
}: {
  senha: string;
  onVencido: () => void;
  onCancelar: () => void;
}) {
  const { email, ir } = useFluxo();
  // Confirmado, a espera só termina quando a conta abre (o fluxo passa ao
  // "pronto"); bloqueada ou com falha, volta para a senha com o recado.
  const parou = useCallback(() => {}, []);
  const venceu = useCallback((v: boolean) => v && onVencido(), [onVencido]);
  const falhou = useCallback((msg: string) => ir('senha', { msg, campo: '' }), [ir]);
  useLoginChallengePoll(true, email, senha, parou, venceu, falhou);
  return (
    <>
      <EmailDito email={email} rotulo="Entrando como" />
      <h1 ref={focusOnMount} tabIndex={-1} className="aut-titulo">
        Confirme pelo <em>e-mail.</em>
      </h1>
      <p className="aut-apoio mt-2.5">
        Por segurança, mandamos um e‑mail para você. Toque em <strong className="text-ink">Sim, fui eu</strong> na
        mensagem: esta tela continua sozinha assim que você confirmar.
      </p>
      <div role="status" className="mt-8 flex items-center gap-4 text-[14.5px] text-mid">
        <Alinhavo />
        Esperando a confirmação…
      </div>
      <p className="aut-dica mt-6">Não chegou? Olhe em Promoções (Gmail) ou em Lixo eletrônico (Hotmail e Outlook).</p>
      <button type="button" onClick={onCancelar} className="aut-link mt-4">
        Cancelar e voltar
      </button>
    </>
  );
}
