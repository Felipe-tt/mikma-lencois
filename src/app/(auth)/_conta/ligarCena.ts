import { Component, useCallback, useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';

import { ceuEm, nomeDoCeu } from '@/lib/auth/ceu';
import { descobrirLugar, lugarDeAgora } from '@/lib/auth/lugar.client';
import { registrarVento } from '@/lib/auth/saida.client';

import type { Cena, Sentido } from './cena/cena';

// O ar corre por baixo do lençol só na primeira tela da visita.
let jaChegou = false;

/** A ordem do caminho: é ela que diz para que lado o vento sopra. */
const ORDEM: Record<string, number> = {
  email: 0,
  senha: 1,
  esperando: 2,
  nome: 2,
  esqueci: 2,
  enviado: 3,
  'esqueci-enviado': 3,
  'criar-senha': 4,
  fim: 5,
};
export function sentido(de: string, para: string): Sentido {
  // Conferir um link não é um passo da pessoa: a tela só troca.
  if (de === 'conferindo') return 0;
  return (ORDEM[para] ?? 1) >= (ORDEM[de] ?? 0) ? 1 : -1;
}

type Aparelho = Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };

const ceu = () => ceuEm(Date.now(), lugarDeAgora());
/** Marca o céu de agora no <html>: o CSS escolhe as cores das letras e o quadro parado. */
const marcarCeu = () => {
  const nome = nomeDoCeu(ceu());
  if (document.documentElement.dataset.ceu !== nome) document.documentElement.dataset.ceu = nome;
};

/** Economia de dados ou celular bem antigo (até 1 GB): fica o quadro parado, sem baixar a cena. */
const economiza = () => {
  const { connection, deviceMemory = 8 } = navigator as Aparelho;
  return connection?.saveData === true || deviceMemory <= 1;
};
/**
 * Celular fraco de verdade (até 2 GB): a cena vem mais leve e sem vento, e ao
 * primeiro atraso para de vez. O navegador arredonda a memória para baixo, por
 * isso o corte não sobe: pegaria aparelho bom. Os outros a cena mede rodando.
 */
const fraco = () => {
  const { deviceMemory = 8, hardwareConcurrency = 8 } = navigator as Aparelho;
  return deviceMemory <= 2 || hardwareConcurrency < 4;
};

/**
 * Liga a cena (o lençol e a luz) aos passos do formulário. Ela baixa e monta
 * depois da primeira pintura, com a página já respondendo; se não vier, fica
 * o quadro parado do CSS e nada mais muda.
 */
export function useCena(pagina: RefObject<HTMLElement | null>, parada: boolean) {
  const cena = useRef<Cena | null>(null);

  useLayoutEffect(marcarCeu, []);
  useEffect(() => {
    void descobrirLugar().then(marcarCeu);
    const t = setInterval(marcarCeu, 20_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const el = pagina.current;
    if (parada || !el || economiza()) return;
    let viva = true;
    let esquecer = () => {};
    const montar = async () => {
      const { montar: criar } = await import('./cena/cena');
      if (!viva) return;
      const nova = await criar({
        pagina: el,
        ceu,
        calma: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        chegada: !jaChegou,
        fraco: fraco(),
      });
      if (!nova) return;
      if (!viva) {
        nova.desmontar();
        return;
      }
      cena.current = nova;
      esquecer = registrarVento(nova);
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
      esquecer();
      cena.current?.desmontar();
      cena.current = null;
    };
  }, [pagina, parada]);

  // Se a cena falhar no meio, ela sai e o passo novo já está na tela.
  const tentar = useCallback((f: (c: Cena) => void) => {
    const c = cena.current;
    if (!c) return;
    try {
      f(c);
    } catch {
      cena.current = null;
      c.desmontar();
    }
  }, []);
  const antes = useCallback(() => tentar(c => c.fotografar()), [tentar]);
  const depois = useCallback((s: Sentido) => tentar(c => c.trocar(s)), [tentar]);
  return { antes, depois };
}

interface PropsDaTroca {
  passo: string;
  antes: () => void;
  depois: (s: Sentido) => void;
  children: ReactNode;
}

/**
 * Avisa a cena em volta da troca de passo: antes, com a página ainda como
 * estava, e depois, com a nova pronta e ainda não pintada. É uma classe
 * porque só getSnapshotBeforeUpdate roda nesse antes.
 */
export class Troca extends Component<PropsDaTroca> {
  getSnapshotBeforeUpdate({ passo }: PropsDaTroca) {
    if (passo !== this.props.passo) this.props.antes();
    return null;
  }
  componentDidUpdate({ passo }: PropsDaTroca) {
    if (passo !== this.props.passo) this.props.depois(sentido(passo, this.props.passo));
  }
  render() {
    return this.props.children;
  }
}
