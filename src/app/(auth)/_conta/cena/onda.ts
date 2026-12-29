import type { Medidas } from './medidas';
import { RASTRO } from './tecido';

/**
 * A troca de passo: um sopro de vento atravessa o lençol. O que estava
 * escrito desfia, os fios da malha correm com a onda, e atrás dela outros
 * fios chegam e tecem o passo novo. Quem desenha é a placa de vídeo
 * (cena/tecido.ts); aqui fica por onde e em quanto tempo a onda passa.
 */
/** Para onde a onda corre na ida; na volta é o contrário. O mesmo rumo do tecido. */
const RUMO = [0.94, 0.342] as const;
const DURA = { celular: 1050, mesa: 1200 };

/** Entra e sai macio, sem parar no meio. */
export const andamento = (t: number) => t + (t * t * (3 - 2 * t) - t) * 0.55;

export function criarOnda({ W, V, largo }: Medidas, topo: number, ida: boolean) {
  const largura = largo ? Math.min(230, 90 + W * 0.045) : 92;
  const [dx, dy] = RUMO;
  // As pontas da tela visível, medidas no rumo da onda.
  const [a, b] = [topo * dy, W * dx + (topo + V) * dy];
  const [de, ate] = [(ida ? a : -b) - largura * 1.6, (ida ? b : -a) + largura * (Number(RASTRO) + 0.4)];
  return {
    ms: largo ? DURA.mesa : DURA.celular,
    /** Frente, largura e sentido, como a placa de vídeo lê. */
    pano: (t: number): [number, number, number] => [de + (ate - de) * andamento(t), largura, ida ? 1 : -1],
  };
}
export type Onda = ReturnType<typeof criarOnda>;
