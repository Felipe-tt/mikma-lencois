import type { Ceu } from '@/lib/auth/ceu';

/**
 * A luz do lençol acompanha o sol de verdade (lib/auth/ceu.ts): rosada ao
 * amanhecer, clara e alta ao meio-dia, dourada à tarde, azulada quando ele
 * se põe e luar de noite. Entre um céu e outro as cores se misturam, então
 * a tela muda aos poucos o tempo todo.
 */
export interface Luz {
  /** Direção: x, y e altura. */
  dir: readonly number[];
  chave: readonly number[];
  ambiente: readonly number[];
  /** Quanto o caixilho escurece o que está fora da luz (0 a 1). */
  forca: number;
  /** Letras claras no pano escuro. */
  escuro: boolean;
  /** O mesmo para a placa de vídeo, que passa de 0 a 1 aos poucos. */
  noite: number;
}
/** Onde a janela cai: centro em px e metade do tamanho em frações da altura da tela. */
export type Janela = [x: number, y: number, w: number, h: number];

const entre = (a: number, b: number, t: number) => a + (b - a) * t;
const limite = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Cor da luz e do ambiente (3 + 3), força da janela e altura da luz, por altura do sol em graus. */
type Tom = readonly [altura: number, ...cores: number[]];
const DE_DIA: readonly Tom[] = [
  [-5, 0.08, 0.075, 0.09, 0.335, 0.305, 0.33, 0, 0.3],
  [-2.5, 0.24, 0.145, 0.125, 0.385, 0.322, 0.315, 0.45, 0.28],
  [0.5, 0.52, 0.28, 0.16, 0.42, 0.348, 0.33, 0.8, 0.28],
  [6, 0.63, 0.41, 0.225, 0.48, 0.405, 0.352, 0.9, 0.34],
  [18, 0.6, 0.485, 0.335, 0.525, 0.458, 0.398, 0.92, 0.42],
  [42, 0.575, 0.495, 0.385, 0.522, 0.472, 0.422, 0.9, 0.48],
  [75, 0.585, 0.52, 0.425, 0.535, 0.492, 0.445, 0.88, 0.56],
];
/** Depois que as letras viram claras: do azul do fim do crepúsculo ao luar. */
const DE_NOITE: readonly Tom[] = [
  [-13, 0.123, 0.135, 0.1575, 0.0165, 0.0133, 0.0112, 0.93, 0.42],
  [-9, 0.075, 0.09, 0.125, 0.048, 0.056, 0.085, 0.75, 0.42],
  [-5, 0.03, 0.036, 0.055, 0.105, 0.115, 0.165, 0.3, 0.42],
];
function tomEm(tons: readonly Tom[], altura: number) {
  const a = limite(altura, tons[0][0], tons[tons.length - 1][0]);
  const i = Math.max(
    1,
    tons.findIndex(t => t[0] >= a),
  );
  const [de, ate] = [tons[i - 1], tons[i]];
  const t = (a - de[0]) / (ate[0] - de[0]);
  return de.map((v, k) => entre(v, ate[k], t));
}

/** `tema`: a pessoa escolheu o tema escuro, e ele fica escuro o dia todo, só mais quente com sol. */
export function luzDe({ altura, subindo }: Ceu, noite: boolean, tema: boolean, largo: boolean): Luz {
  const escuro = noite || tema;
  const tons = escuro ? DE_NOITE : DE_DIA;
  const [, r, g, b, ar, ag, ab, forca, sobe] = tomEm(tons, tema ? Math.min(altura, -13) : altura);
  let chave = [r, g, b];
  let ambiente = [ar, ag, ab];
  if (escuro) {
    const k = largo ? 1 : 0.87;
    // De dia, no tema escuro, o quarto está fechado e o que entra é um fio de sol.
    const sol = tema ? limite((altura + 5) / 20, 0, 1) : 0;
    chave = [entre(r, 0.168, sol) * k, entre(g, 0.127, sol) * k, entre(b, 0.088, sol) * k];
  } else if (subindo) {
    // A manhã é mais fria que a tarde, com um rosa que some quando o sol sobe.
    const rosa = limite(1 - altura / 14, 0, 1);
    chave = [r * 0.97, g * (1 - 0.03 * rosa), b * (1.07 + 0.16 * rosa)];
    ambiente = [ar * 0.98, ag, ab * (1.025 + 0.045 * rosa)];
  }
  // Ao longo do dia a luz gira um pouco e o relevo muda com ela.
  const giro = escuro ? 0 : (subindo ? -1 : 1) * limite((60 - altura) / 60, 0, 1) * 0.12;
  const [x, y] = escuro ? [-0.7, -0.52] : [-0.8, -0.44];
  const dir = [x * Math.cos(giro) - y * Math.sin(giro), x * Math.sin(giro) + y * Math.cos(giro), sobe];
  return { dir, chave, ambiente, forca, escuro, noite: escuro ? 1 : 0 };
}

const mistura = (a: readonly number[], b: readonly number[], t: number) => a.map((v, i) => entre(v, b[i], t));
/** Uma luz no meio do caminho entre duas. */
export const entreLuzes = (a: Luz, b: Luz, t: number): Luz => ({
  dir: mistura(a.dir, b.dir, t),
  chave: mistura(a.chave, b.chave, t),
  ambiente: mistura(a.ambiente, b.ambiente, t),
  forca: entre(a.forca, b.forca, t),
  noite: entre(a.noite, b.noite, t),
  escuro: b.escuro,
});
/** Diferença que o olho pega: melhor passar aos poucos. */
export const saltaAosOlhos = (a: Luz, b: Luz) =>
  a.ambiente.some((v, i) => Math.abs(v - b.ambiente[i]) > 0.015 || Math.abs(a.chave[i] - b.chave[i]) > 0.02);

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
