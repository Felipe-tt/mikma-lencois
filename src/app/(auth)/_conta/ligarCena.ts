import { useEffect, useRef, type FocusEvent, type FormEvent, type RefObject } from 'react';

import { periodoDoDia } from '@/lib/auth/saudacao';

import type { Cena } from './cena/cena';
import { primeiroNome } from './primeiroNome';

interface Estado {
  passo: string;
  nome: string;
  comErro: boolean;
  /** No fim, a versão curta. */
  breve: boolean;
}

// A linha entra e borda o logo só na primeira tela da visita.
let jaChegou = false;

/** Deixa a cena igual ao passo de agora. */
function levar(cena: Cena, { passo, nome, breve }: Estado) {
  if (passo === 'fim') void cena.fechar(primeiroNome(nome), !breve);
  else void cena.passo(passo);
}

const economiza = () =>
  (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

/**
 * Liga a cena (o lençol, a linha e o bordado) aos passos do formulário. Ela
 * baixa e monta depois da primeira pintura, com a página já respondendo; se
 * não vier, fica o quadro parado do CSS e nada mais muda.
 */
export function useCena(pagina: RefObject<HTMLElement | null>, estado: Estado, parada: boolean) {
  const cena = useRef<Cena | null>(null);
  const agora = useRef(estado);
  const { passo, nome, comErro } = estado;
  useEffect(() => {
    agora.current = estado;
  });

  useEffect(() => {
    const el = pagina.current;
    if (parada || !el || economiza()) return;
    let viva = true;
    const montar = async () => {
      const { montar: criar } = await import('./cena/cena');
      if (!viva) return;
      const calma = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const nova = await criar({
        pagina: el,
        escuro: document.documentElement.classList.contains('dark'),
        periodo: periodoDoDia(new Date().getHours()),
        calma,
        chegada: !jaChegou,
      });
      if (!viva) {
        nova.desmontar();
        return;
      }
      cena.current = nova;
      const e = agora.current;
      if (e.passo !== 'fim') nova.escrever(primeiroNome(e.nome), jaChegou);
      levar(nova, e);
      jaChegou = true;
    };
    const comecar = () => void montar().catch(() => {}); // sem a cena, o formulário segue igual
    let ocioso = 0;
    const t = setTimeout(() => {
      if (typeof requestIdleCallback === 'function') ocioso = requestIdleCallback(comecar, { timeout: 1500 });
      else comecar();
    }, 60);
    return () => {
      viva = false;
      clearTimeout(t);
      if (ocioso) cancelIdleCallback(ocioso);
      cena.current?.desmontar();
      cena.current = null;
    };
  }, [pagina, parada]);

  useEffect(() => {
    if (cena.current) levar(cena.current, agora.current);
  }, [passo]);
  useEffect(() => {
    if (agora.current.passo !== 'fim') cena.current?.escrever(primeiroNome(nome));
  }, [nome]);
  useEffect(() => {
    cena.current?.frouxa(comErro);
  }, [comErro]);

  return {
    /** A linha sente a tecla. Na senha, sempre no mesmo lugar: não conta quantas letras tem. */
    onInput(e: FormEvent) {
      const campo = e.target;
      if (!(campo instanceof HTMLInputElement) || !campo.matches('.aut-campo')) return;
      const senha = campo.id.includes('senha');
      cena.current?.tecla(senha ? 0.5 : Math.min(0.92, 0.05 + campo.value.length * 0.026));
    },
    /** Outro campo do mesmo passo: a linha vai para ele. */
    onFocus(e: FocusEvent) {
      if (e.target.matches('.aut-campo')) requestAnimationFrame(() => cena.current?.seguirFoco());
    },
  };
}
