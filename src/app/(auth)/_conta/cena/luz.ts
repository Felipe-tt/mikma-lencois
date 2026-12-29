import type { Periodo } from '@/lib/auth/saudacao';

/**
 * A luz do lençol: uma janela só, sempre do alto à esquerda, com o caixilho
 * projetado no pano. De manhã ela é clara, à tarde dourada, à noite baixa e
 * quente; no tema escuro é a lua. A placa de vídeo pinta o pano com estes
 * números (malha.ts) e a etiqueta recebe a mesma luz por aqui.
 */
export interface Luz {
  /** Direção: x, y e altura. */
  dir: readonly number[];
  janela: readonly number[];
  ambiente: readonly number[];
  /** Quanto o caixilho escurece o que está fora da luz (0 a 1). */
  forca: number;
  escuro: boolean;
}
/** Onde a janela cai: centro em px e metade do tamanho em frações da altura da tela. */
export interface Janela {
  x: number;
  y: number;
  w: number;
  h: number;
}

const DO_DIA: Record<Periodo, Omit<Luz, 'escuro'>> = {
  manha: { dir: [-0.8, -0.46, 0.5], janela: [0.46, 0.43, 0.395], ambiente: [0.5, 0.49, 0.48], forca: 0.76 },
  tarde: { dir: [-0.84, -0.38, 0.42], janela: [0.52, 0.44, 0.35], ambiente: [0.5, 0.465, 0.43], forca: 0.8 },
  noite: { dir: [-0.88, -0.34, 0.38], janela: [0.56, 0.43, 0.29], ambiente: [0.45, 0.4, 0.37], forca: 0.86 },
};
const LUA: Omit<Luz, 'escuro'> = {
  dir: [-0.7, -0.52, 0.42],
  janela: [0.112, 0.121, 0.142],
  ambiente: [0.0245, 0.0205, 0.0175],
  forca: 0.93,
};

export const luzDe = (periodo: Periodo, escuro: boolean): Luz => ({ ...(escuro ? LUA : DO_DIA[periodo]), escuro });

/** A janela fica em volta da etiqueta: é nela que a luz assenta. */
export function ondeCai(
  {
    W,
    V,
    largo,
    etiqueta: e,
  }: { W: number; V: number; largo: boolean; etiqueta: { x: number; y: number; w: number; h: number } },
  escuro: boolean,
): Janela {
  if (largo) {
    if (escuro) return { x: e.x + e.w * 0.52, y: e.y + e.h * 0.46, w: 0.31, h: 0.5 };
    return { x: 0.4 * W, y: 0.44 * V, w: 0.36, h: 0.6 };
  }
  const y = Math.min(e.y + e.h * 0.6, V * 0.32);
  if (escuro) return { x: e.x + e.w * 0.56, y, w: 0.2, h: 0.3 };
  return { x: 0.56 * W, y, w: 0.23, h: 0.36 };
}

const rampa = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Quanto da luz da janela chega neste ponto (a mesma conta do shader, com o pano liso). */
export function naJanela(j: Janela, V: number, px: number, py: number) {
  const a = (px - j.x) / V;
  const b = (py - j.y) / V;
  const y = b * 0.9 - a * 0.44;
  const x = a * 0.9 + b * 0.44 + y * 0.1;
  const macio = (0.03 + 0.018 * Math.min(1, Math.max(0, y + 0.5))) * Math.min(1.1, Math.max(0.62, j.h * 2));
  const dentro = rampa(j.w + macio, j.w - macio, Math.abs(x)) * rampa(j.h + macio, j.h - macio, Math.abs(y));
  const barra = (d: number, meia: number) => 0.25 + 0.75 * rampa(meia, meia + macio * 1.2, Math.abs(d));
  let luz = dentro * barra(x, 0.01);
  for (const i of [-1, 0, 1]) luz *= barra(y - i * j.h * 0.5, 0.01);
  return luz;
}

/** A cor (0 a 255) que multiplica a etiqueta num ponto com `dentro` da luz da janela. */
export function sobreAEtiqueta({ janela, ambiente, forca, escuro }: Luz, dentro: number) {
  const chega = 1 - forca + forca * dentro;
  // A etiqueta é clara e devolve luz do quarto: no escuro ela não some fora da janela.
  const volta = escuro ? 1.6 : 1.06;
  const cheia = Math.max(...janela.map((v, i) => v + ambiente[i] * volta));
  return janela.map((v, i) => 255 * Math.min(1, (ambiente[i] * volta + v * chega) / cheia) ** 0.4545);
}
