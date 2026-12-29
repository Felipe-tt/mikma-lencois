import type { Periodo } from '@/lib/auth/saudacao';

/**
 * A luz do lençol. De dia entra pela janela, do alto à esquerda, e o
 * caixilho aparece no pano; à noite é um abajur do alto à direita; no tema
 * escuro é a lua. A placa de vídeo pinta o pano com estes números.
 */
export interface Luz {
  /** Direção: x, y e altura. */
  dir: readonly number[];
  chave: readonly number[];
  ambiente: readonly number[];
  /** Quanto o caixilho escurece o que está fora da luz (0 a 1). */
  forca: number;
  abajur: boolean;
  escuro: boolean;
}
/** Onde a janela cai: centro em px e metade do tamanho em frações da altura da tela. */
export type Janela = [x: number, y: number, w: number, h: number];

const DO_DIA: Record<Periodo, Omit<Luz, 'escuro' | 'abajur'>> = {
  manha: { dir: [-0.8, -0.46, 0.46], chave: [0.53, 0.485, 0.415], ambiente: [0.5, 0.476, 0.452], forca: 0.9 },
  tarde: { dir: [-0.8, -0.44, 0.42], chave: [0.6, 0.485, 0.335], ambiente: [0.525, 0.458, 0.398], forca: 0.92 },
  noite: { dir: [0.78, -0.5, 0.34], chave: [0.66, 0.54, 0.43], ambiente: [0.375, 0.325, 0.288], forca: 0 },
};
const lua = (largo: boolean): Omit<Luz, 'escuro' | 'abajur'> => {
  const k = largo ? 0.15 : 0.13;
  return {
    dir: [-0.7, -0.52, 0.42],
    chave: [0.82 * k, 0.9 * k, 1.05 * k],
    ambiente: [0.0165, 0.0133, 0.0112],
    forca: 0.93,
  };
};

export function luzDe(periodo: Periodo, escuro: boolean, largo: boolean): Luz {
  return { ...(escuro ? lua(largo) : DO_DIA[periodo]), abajur: !escuro && periodo === 'noite', escuro };
}

interface Lugar {
  W: number;
  V: number;
  largo: boolean;
  etiqueta: Retangulo;
}
export interface Retangulo {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A janela cai em volta da etiqueta; no fim, vai para cima do que se lê. */
export function ondeCai({ W, V, largo, etiqueta: e }: Lugar, escuro: boolean, alvo?: Retangulo): Janela {
  let j: Janela;
  if (escuro) {
    j = largo ? [e.x + e.w * 0.46, e.y + e.h * 0.4, 0.31, 0.5] : [e.x + e.w * 0.6, e.y + e.h * 0.55, 0.19, 0.3];
  } else if (!largo) {
    j = [0.56 * W, 0.27 * V, 0.25, 0.36];
  } else {
    // Tela muito larga: a luz cresce e chega até o formulário, no meio.
    j = W > 2 * V ? [e.x + e.w * 0.2, 0.44 * V, 0.66, 0.72] : [e.x + e.w * 0.42, 0.44 * V, 0.44, 0.6];
  }
  if (alvo) {
    j[0] = alvo.x + alvo.w * (largo ? 0.36 : 0.5);
    j[1] = alvo.y + alvo.h * 0.5;
  }
  return j;
}
