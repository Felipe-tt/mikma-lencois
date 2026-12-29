'use client';
import { useCallback } from 'react';

import { focusOnMount } from '@/lib/auth/formFocus';
import { useLoginChallengePoll } from '@/lib/hooks/useLoginChallengePoll';

import { EtiquetaEmail } from './Etiqueta';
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
  const falhou = useCallback((msg: string) => ir('senha', 'volta', { msg, campo: '' }), [ir]);
  useLoginChallengePoll(true, email, senha, parou, venceu, falhou);
  return (
    <>
      <EtiquetaEmail email={email} rotulo="Entrando como" />
      <h1 ref={focusOnMount} tabIndex={-1} className="aut-titulo">
        Confirme pelo <em>e-mail.</em>
      </h1>
      <p className="aut-apoio mt-4">
        Por segurança, mandamos um e‑mail para você. Toque em <strong className="text-ink">Sim, fui eu</strong> na
        mensagem: esta tela continua sozinha assim que você confirmar.
      </p>
      <div role="status" className="mt-8 flex items-center gap-4 text-[14.5px] text-mid">
        <svg aria-hidden="true" className="aut-costura aut-alinhavo w-16 shrink-0" height="2">
          <line x1="0" y1="1" x2="100%" y2="1" />
        </svg>
        Esperando a confirmação…
      </div>
      <p className="aut-dica mt-6">Não chegou? Olhe em Promoções (Gmail) ou em Lixo eletrônico (Hotmail e Outlook).</p>
      <button type="button" onClick={onCancelar} className="aut-link mt-4">
        Cancelar e voltar
      </button>
    </>
  );
}
