'use client';
import { addTransitionType, createContext, startTransition, useCallback, useContext, useEffect, useState } from 'react';

import { useFlash } from '@/lib/hooks/useFlash';

/**
 * Estado do fluxo único de conta: e-mail primeiro e, depois, a senha ou
 * "criar conta com este e-mail". A tela nunca muda conforme o e-mail tem
 * conta ou não (ninguém descobre por aqui quem é cliente da loja): quem
 * decide o caminho é a pessoa.
 *
 * Passos: email, senha, esperando (confirmação de login pelo e-mail), nome
 * (criar conta), enviado (link de confirmação mandado), esqueci,
 * esqueci-enviado e criar-senha (volta do link do e-mail). O "pronto" vem
 * da conta aberta, não daqui (ver FluxoConta).
 */
export type Passo =
  'email' | 'senha' | 'esperando' | 'nome' | 'enviado' | 'esqueci' | 'esqueci-enviado' | 'criar-senha';

export type Direcao = 'ida' | 'volta';

interface Erro {
  msg: string;
  /** id do campo a que o erro se refere ('' = erro geral, lido pelo role="alert"). */
  campo: string;
}
const SEM_ERRO: Erro = { msg: '', campo: '' };

export function useEstadoDoFluxo(inicial: Passo, emailInicial: string) {
  const [passo, setPasso] = useState<Passo>(inicial);
  const [email, setEmail] = useState(emailInicial);
  const [erro, setErroState] = useState<Erro>(SEM_ERRO);
  const [ocupado, setOcupado] = useState(false);
  const [espera, setEspera] = useState(0);
  // A conta foi criada agora (senha ou primeira vez com o Google): o fim é o bordado inteiro.
  const [contaNova, setContaNova] = useState(false);
  const [reenviado, avisarReenvio, limparReenvio] = useFlash(4000);

  // Contador do "enviar de novo" (60 s, como o servidor).
  useEffect(() => {
    if (espera <= 0) return;
    const t = setTimeout(() => setEspera(s => s - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);

  // Estável: vai para o efeito do passkey no campo de e-mail.
  const setErro = useCallback((msg: string, campo = '') => setErroState({ msg, campo }), []);

  /** Troca de passo com a transição de ida ou de volta (View Transitions, onde houver). */
  const ir = useCallback((p: Passo, direcao: Direcao = 'ida', comErro: Erro = SEM_ERRO) => {
    startTransition(() => {
      addTransitionType(direcao);
      setPasso(p);
      setErroState(comErro);
    });
  }, []);

  return {
    passo,
    ir,
    /** Sem transição: para abrir já no passo certo (link do e-mail), ainda no primeiro desenho. */
    definir: setPasso,
    email,
    setEmail,
    erro,
    setErro,
    ocupado,
    setOcupado,
    espera,
    setEspera,
    contaNova,
    setContaNova,
    reenviado,
    avisarReenvio,
    limparReenvio,
  };
}

type EstadoDoFluxo = ReturnType<typeof useEstadoDoFluxo>;

const Ctx = createContext<EstadoDoFluxo | null>(null);
export const FluxoProvider = Ctx;

export function useFluxo() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useFluxo fora do FluxoConta');
  return v;
}

/** "Enviar de novo em 42 s" */
export function textoReenvio(espera: number, ocupado: boolean, normal: string) {
  if (ocupado) return 'Enviando…';
  return espera > 0 ? `${normal} em ${espera} s` : normal;
}
