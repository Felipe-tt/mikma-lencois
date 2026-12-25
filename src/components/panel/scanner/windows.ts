/**
 * Onde olhar em cada passada do leitor. O ML Kit (por trás do
 * BarcodeDetector no Android) lê bem quando cada módulo do QR tem uns 3
 * pixels; numa imagem inteira de 4K reduzida, uma etiqueta a 1 m some. Por
 * isso cada quadro da câmera é lido em janelas:
 *
 * - `inteiro`: a imagem toda, no máximo em Full HD (o leitor de antes);
 * - `centro`: o meio, sem reduzir (zoom de 2x sem perder o campo);
 * - `lupa`: o meio do meio, ampliado (etiquetas longe, onde se mira);
 * - `canto`: quatro janelas nos cantos, sem reduzir (etiqueta longe fora
 *   do meio);
 * - `seguir`: uma janela justa em volta de uma etiqueta pequena já vista,
 *   para ela não sumir entre uma passada e outra.
 *
 * As com `realce` passam antes por um filtro na GPU (contraste local e
 * nitidez), que salva etiqueta com reflexo, sombra ou pouco contraste.
 */
export interface ScanWindow {
  id: string;
  /** Recorte, em pixels do vídeo. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Tamanho da imagem mandada ao leitor. */
  ow: number;
  oh: number;
  realce: boolean;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Lado maior da imagem mandada ao leitor: acima disso ele fica lento (é o Full HD de antes). */
const OUTPUT_MAX = 1920;
/** Abaixo disso a janela é ampliada (o leitor acha melhor módulos maiores). */
const OUTPUT_MIN = 960;
/** Lado do QR, na imagem mandada ao leitor, que já lê com folga. */
const GOOD_SIDE = 72;
/** Lado do QR que a janela `seguir` procura deixar. */
const FOLLOW_SIDE = 160;

const par = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Recorte com a saída ajustada: reduz o que passa de SAIDA_MAX e amplia o que fica abaixo de `min`. */
export function fit(id: string, c: Box, enhance: boolean, min = OUTPUT_MIN, max = OUTPUT_MAX): ScanWindow {
  const longest = Math.max(c.w, c.h);
  let s = 1;
  if (longest > max) s = max / longest;
  else if (longest < min) s = min / longest;
  return {
    id,
    x: Math.round(c.x),
    y: Math.round(c.y),
    w: Math.round(c.w),
    h: Math.round(c.h),
    ow: par(c.w * s),
    oh: par(c.h * s),
    realce: enhance,
  };
}

function middle(vw: number, vh: number, f: number): Box {
  return { x: (vw * (1 - f)) / 2, y: (vh * (1 - f)) / 2, w: vw * f, h: vh * f };
}

/** `max` menor que Full HD quando as etiquetas à vista são grandes: lê igual, em menos tempo. */
export function fullWindow(vw: number, vh: number, enhance = false, max = OUTPUT_MAX): ScanWindow {
  return fit(enhance ? 'inteiro+' : 'inteiro', { x: 0, y: 0, w: vw, h: vh }, enhance, 0, max);
}

/** Lado maior da passada `inteiro` para que o menor QR visto fique com ~1,6 x LADO_BOM (de 960 a Full HD). */
export function fullFor(smallestSide: number | null, vw: number, vh: number): number {
  if (smallestSide === null) return OUTPUT_MAX;
  const longest = Math.max(vw, vh);
  const target = (longest * (GOOD_SIDE * 1.6)) / Math.max(smallestSide, 1);
  return Math.round(Math.min(OUTPUT_MAX, Math.max(960, target)) / 16) * 16;
}

export function centerWindow(vw: number, vh: number, enhance = false): ScanWindow {
  return fit(enhance ? 'centro+' : 'centro', middle(vw, vh, 0.5), enhance);
}

export function magnifierWindow(vw: number, vh: number, enhance = true): ScanWindow {
  return fit(enhance ? 'lupa+' : 'lupa', middle(vw, vh, 0.3), enhance, 1280);
}

/** Cantos na ordem: cima-esq, cima-dir, baixo-dir, baixo-esq. Cobrem a imagem com folga no meio. */
export function cornerWindow(vw: number, vh: number, i: number): ScanWindow {
  const f = 0.56;
  const w = vw * f,
    h = vh * f;
  const x = i === 1 || i === 2 ? vw - w : 0;
  const y = i >= 2 ? vh - h : 0;
  return fit(`canto${i}`, { x, y, w, h }, false);
}

/** Janela quadrada em volta de uma etiqueta já vista, ampliada para o QR ficar com ~LADO_SEGUIR. */
export function followWindow(key: string, b: Box, vw: number, vh: number): ScanWindow {
  const side = Math.max(b.w, b.h);
  const L = Math.min(Math.max(side * 3, 180), vw, vh);
  const cx = b.x + b.w / 2,
    cy = b.y + b.h / 2;
  const x = Math.min(Math.max(cx - L / 2, 0), vw - L);
  const y = Math.min(Math.max(cy - L / 2, 0), vh - L);
  const s = Math.min(Math.max(FOLLOW_SIDE / Math.max(side, 1), 1), 4);
  const o = Math.min(par(L * s), 720);
  return {
    id: `seguir:${key}`,
    x: Math.round(x),
    y: Math.round(y),
    w: Math.round(L),
    h: Math.round(L),
    ow: o,
    oh: o,
    realce: false,
  };
}

/** Janela em volta de um foco do mapa de atenção (attention.ts), ampliada para o grupo ficar com ~300 px. */
function spotWindow(i: number, b: Box, vw: number, vh: number, enhance: boolean): ScanWindow {
  const side = Math.max(b.w, b.h);
  const L = Math.min(Math.max(side * 1.8, 96), vw, vh);
  const cx = b.x + b.w / 2,
    cy = b.y + b.h / 2;
  const x = Math.min(Math.max(cx - L / 2, 0), vw - L);
  const y = Math.min(Math.max(cy - L / 2, 0), vh - L);
  const s = Math.min(Math.max(300 / Math.max(side, 1), 1), 4);
  const o = Math.min(par(L * s), 720);
  return {
    id: `foco${i}${enhance ? '+' : ''}`,
    x: Math.round(x),
    y: Math.round(y),
    w: Math.round(L),
    h: Math.round(L),
    ow: o,
    oh: o,
    realce: enhance,
  };
}

/** Lado do QR (pixels do vídeo) abaixo do qual a passada `inteiro` não dá conta e ele precisa ser seguido. */
export function isSmall(side: number, vw: number, vh: number): boolean {
  const s = Math.min(1, OUTPUT_MAX / Math.max(vw, vh));
  return side * s < GOOD_SIDE;
}

/**
 * A ordem das passadas: a imagem inteira a cada duas (o que está perto
 * aparece logo), o meio e a lupa logo depois, os cantos aos poucos e o
 * realce de vez em quando. Etiquetas pequenas já vistas ganham uma passada
 * de `seguir` a cada três.
 */
const CYCLE = [
  'inteiro',
  'centro',
  'inteiro',
  'lupa+',
  'inteiro',
  'canto',
  'inteiro',
  'centro+',
  'inteiro',
  'lupa',
  'inteiro',
  'canto',
  'inteiro',
  'inteiro+',
] as const;

interface Settings {
  /** Celular mexendo rápido: quadro borrado, só vale a passada barata da imagem inteira. */
  movendo?: boolean;
  /** Lado maior da passada `inteiro` (ver inteiroPara). */
  inteiroMax?: number;
  /** Onde o mapa de atenção viu cara de QR ainda não lido. */
  focos?: Box[];
}

export class Schedule {
  private i = 0;
  private canto = 0;
  private seg = 0;
  private vez = 0;
  private foc = 0;
  private alterna = false;

  private foco(vw: number, vh: number, spots: Box[]): ScanWindow {
    const i = this.foc++;
    // Cada foco sai uma vez cru e outra com realce.
    return spotWindow(i % spots.length, spots[i % spots.length], vw, vh, Math.floor(i / spots.length) % 2 === 1);
  }

  proxima(vw: number, vh: number, follow: Array<{ chave: string; caixa: Box }>, a: Settings = {}): ScanWindow {
    this.vez = (this.vez + 1) % 3;
    const spots = a.focos ?? [];
    if (this.vez === 0 && (follow.length || spots.length)) {
      this.alterna = !this.alterna;
      if (spots.length && (this.alterna || !follow.length)) return this.foco(vw, vh, spots);
      const s = follow[this.seg++ % follow.length];
      return followWindow(s.chave, s.caixa, vw, vh);
    }
    const max = a.inteiroMax ?? OUTPUT_MAX;
    if (a.movendo) return fullWindow(vw, vh, false, max);
    // Com focos, os cantos (busca às cegas) dão a vez a eles.
    if (spots.length && CYCLE[this.i % CYCLE.length] === 'canto') {
      this.i++;
      return this.foco(vw, vh, spots);
    }
    const step = CYCLE[this.i++ % CYCLE.length];
    switch (step) {
      case 'inteiro':
        return fullWindow(vw, vh, false, max);
      case 'inteiro+':
        return fullWindow(vw, vh, true, max);
      case 'centro':
        return centerWindow(vw, vh);
      case 'centro+':
        return centerWindow(vw, vh, true);
      case 'lupa':
        return magnifierWindow(vw, vh, false);
      case 'lupa+':
        return magnifierWindow(vw, vh, true);
      case 'canto':
        return cornerWindow(vw, vh, this.canto++ % 4);
    }
  }
}

/** Cantos achados na janela (pixels da saída) de volta para pixels do vídeo. */
export function toVideo(j: ScanWindow, p: { x: number; y: number }) {
  return { x: j.x + p.x * (j.w / j.ow), y: j.y + p.y * (j.h / j.oh) };
}

/**
 * Janelas do leitor sem o BarcodeDetector (jsQR, que roda na CPU e fica
 * lento com imagem grande). Alterna duas: a imagem inteira reduzida (acha a
 * etiqueta em qualquer lugar) e o meio, onde fica a mira, sem reduzir
 * (etiqueta mais longe). As duas saem com no máximo `lado` pixels no lado maior.
 */
export function jsqrWindow(turn: number, vw: number, vh: number, side: number): ScanWindow {
  if (turn % 2 === 0) {
    const s = Math.min(1, side / Math.max(vw, vh));
    return { id: 'inteiro', x: 0, y: 0, w: vw, h: vh, ow: par(vw * s), oh: par(vh * s), realce: false };
  }
  const L = Math.round(Math.min(vw, vh) * 0.6);
  const s = Math.min(1, side / L);
  return {
    id: 'centro',
    x: Math.round((vw - L) / 2),
    y: Math.round((vh - L) / 2),
    w: L,
    h: L,
    ow: par(L * s),
    oh: par(L * s),
    realce: false,
  };
}
