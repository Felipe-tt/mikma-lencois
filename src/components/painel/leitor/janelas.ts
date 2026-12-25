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
export interface Janela {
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

export interface Caixa {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Lado maior da imagem mandada ao leitor: acima disso ele fica lento (é o Full HD de antes). */
export const SAIDA_MAX = 1920;
/** Abaixo disso a janela é ampliada (o leitor acha melhor módulos maiores). */
const SAIDA_MIN = 960;
/** Lado do QR, na imagem mandada ao leitor, que já lê com folga. */
export const LADO_BOM = 72;
/** Lado do QR que a janela `seguir` procura deixar. */
const LADO_SEGUIR = 160;

const par = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Recorte com a saída ajustada: reduz o que passa de SAIDA_MAX e amplia o que fica abaixo de `min`. */
export function ajustar(id: string, c: Caixa, realce: boolean, min = SAIDA_MIN, max = SAIDA_MAX): Janela {
  const maior = Math.max(c.w, c.h);
  const s = maior > max ? max / maior : maior < min ? min / maior : 1;
  return {
    id,
    x: Math.round(c.x),
    y: Math.round(c.y),
    w: Math.round(c.w),
    h: Math.round(c.h),
    ow: par(c.w * s),
    oh: par(c.h * s),
    realce,
  };
}

function meio(vw: number, vh: number, f: number): Caixa {
  return { x: (vw * (1 - f)) / 2, y: (vh * (1 - f)) / 2, w: vw * f, h: vh * f };
}

/** `max` menor que Full HD quando as etiquetas à vista são grandes: lê igual, em menos tempo. */
export function janelaInteira(vw: number, vh: number, realce = false, max = SAIDA_MAX): Janela {
  return ajustar(realce ? 'inteiro+' : 'inteiro', { x: 0, y: 0, w: vw, h: vh }, realce, 0, max);
}

/** Lado maior da passada `inteiro` para que o menor QR visto fique com ~1,6 x LADO_BOM (de 960 a Full HD). */
export function inteiroPara(menorLado: number | null, vw: number, vh: number): number {
  if (menorLado === null) return SAIDA_MAX;
  const maior = Math.max(vw, vh);
  const alvo = (maior * (LADO_BOM * 1.6)) / Math.max(menorLado, 1);
  return Math.round(Math.min(SAIDA_MAX, Math.max(960, alvo)) / 16) * 16;
}

export function janelaCentro(vw: number, vh: number, realce = false): Janela {
  return ajustar(realce ? 'centro+' : 'centro', meio(vw, vh, 0.5), realce);
}

export function janelaLupa(vw: number, vh: number, realce = true): Janela {
  return ajustar(realce ? 'lupa+' : 'lupa', meio(vw, vh, 0.3), realce, 1280);
}

/** Cantos na ordem: cima-esq, cima-dir, baixo-dir, baixo-esq. Cobrem a imagem com folga no meio. */
export function janelaCanto(vw: number, vh: number, i: number): Janela {
  const f = 0.56;
  const w = vw * f,
    h = vh * f;
  const x = i === 1 || i === 2 ? vw - w : 0;
  const y = i >= 2 ? vh - h : 0;
  return ajustar(`canto${i}`, { x, y, w, h }, false);
}

/** Janela quadrada em volta de uma etiqueta já vista, ampliada para o QR ficar com ~LADO_SEGUIR. */
export function janelaSeguir(chave: string, b: Caixa, vw: number, vh: number): Janela {
  const lado = Math.max(b.w, b.h);
  const L = Math.min(Math.max(lado * 3, 180), vw, vh);
  const cx = b.x + b.w / 2,
    cy = b.y + b.h / 2;
  const x = Math.min(Math.max(cx - L / 2, 0), vw - L);
  const y = Math.min(Math.max(cy - L / 2, 0), vh - L);
  const s = Math.min(Math.max(LADO_SEGUIR / Math.max(lado, 1), 1), 4);
  const o = Math.min(par(L * s), 720);
  return {
    id: `seguir:${chave}`,
    x: Math.round(x),
    y: Math.round(y),
    w: Math.round(L),
    h: Math.round(L),
    ow: o,
    oh: o,
    realce: false,
  };
}

/** Janela em volta de um foco do mapa de atenção (atencao.ts), ampliada para o grupo ficar com ~300 px. */
export function janelaFoco(i: number, b: Caixa, vw: number, vh: number, realce: boolean): Janela {
  const lado = Math.max(b.w, b.h);
  const L = Math.min(Math.max(lado * 1.8, 96), vw, vh);
  const cx = b.x + b.w / 2,
    cy = b.y + b.h / 2;
  const x = Math.min(Math.max(cx - L / 2, 0), vw - L);
  const y = Math.min(Math.max(cy - L / 2, 0), vh - L);
  const s = Math.min(Math.max(300 / Math.max(lado, 1), 1), 4);
  const o = Math.min(par(L * s), 720);
  return {
    id: `foco${i}${realce ? '+' : ''}`,
    x: Math.round(x),
    y: Math.round(y),
    w: Math.round(L),
    h: Math.round(L),
    ow: o,
    oh: o,
    realce,
  };
}

/** Lado do QR (pixels do vídeo) abaixo do qual a passada `inteiro` não dá conta e ele precisa ser seguido. */
export function pequeno(lado: number, vw: number, vh: number): boolean {
  const s = Math.min(1, SAIDA_MAX / Math.max(vw, vh));
  return lado * s < LADO_BOM;
}

/**
 * A ordem das passadas: a imagem inteira a cada duas (o que está perto
 * aparece logo), o meio e a lupa logo depois, os cantos aos poucos e o
 * realce de vez em quando. Etiquetas pequenas já vistas ganham uma passada
 * de `seguir` a cada três.
 */
const CICLO = [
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

export interface Ajustes {
  /** Celular mexendo rápido: quadro borrado, só vale a passada barata da imagem inteira. */
  movendo?: boolean;
  /** Lado maior da passada `inteiro` (ver inteiroPara). */
  inteiroMax?: number;
  /** Onde o mapa de atenção viu cara de QR ainda não lido. */
  focos?: Caixa[];
}

export class Agenda {
  private i = 0;
  private canto = 0;
  private seg = 0;
  private vez = 0;
  private foc = 0;
  private alterna = false;

  private foco(vw: number, vh: number, focos: Caixa[]): Janela {
    const i = this.foc++;
    // Cada foco sai uma vez cru e outra com realce.
    return janelaFoco(i % focos.length, focos[i % focos.length], vw, vh, Math.floor(i / focos.length) % 2 === 1);
  }

  proxima(vw: number, vh: number, seguir: Array<{ chave: string; caixa: Caixa }>, a: Ajustes = {}): Janela {
    this.vez = (this.vez + 1) % 3;
    const focos = a.focos ?? [];
    if (this.vez === 0 && (seguir.length || focos.length)) {
      this.alterna = !this.alterna;
      if (focos.length && (this.alterna || !seguir.length)) return this.foco(vw, vh, focos);
      const s = seguir[this.seg++ % seguir.length];
      return janelaSeguir(s.chave, s.caixa, vw, vh);
    }
    const max = a.inteiroMax ?? SAIDA_MAX;
    if (a.movendo) return janelaInteira(vw, vh, false, max);
    // Com focos, os cantos (busca às cegas) dão a vez a eles.
    if (focos.length && CICLO[this.i % CICLO.length] === 'canto') {
      this.i++;
      return this.foco(vw, vh, focos);
    }
    const nome = CICLO[this.i++ % CICLO.length];
    switch (nome) {
      case 'inteiro':
        return janelaInteira(vw, vh, false, max);
      case 'inteiro+':
        return janelaInteira(vw, vh, true, max);
      case 'centro':
        return janelaCentro(vw, vh);
      case 'centro+':
        return janelaCentro(vw, vh, true);
      case 'lupa':
        return janelaLupa(vw, vh, false);
      case 'lupa+':
        return janelaLupa(vw, vh, true);
      case 'canto':
        return janelaCanto(vw, vh, this.canto++ % 4);
    }
  }
}

/** Cantos achados na janela (pixels da saída) de volta para pixels do vídeo. */
export function paraVideo(j: Janela, p: { x: number; y: number }) {
  return { x: j.x + p.x * (j.w / j.ow), y: j.y + p.y * (j.h / j.oh) };
}

/**
 * Janelas do leitor sem o BarcodeDetector (jsQR, que roda na CPU e fica
 * lento com imagem grande). Alterna duas: a imagem inteira reduzida (acha a
 * etiqueta em qualquer lugar) e o meio, onde fica a mira, sem reduzir
 * (etiqueta mais longe). As duas saem com no máximo `lado` pixels no lado maior.
 */
export function janelaJsqr(vez: number, vw: number, vh: number, lado: number): Janela {
  if (vez % 2 === 0) {
    const s = Math.min(1, lado / Math.max(vw, vh));
    return { id: 'inteiro', x: 0, y: 0, w: vw, h: vh, ow: par(vw * s), oh: par(vh * s), realce: false };
  }
  const L = Math.round(Math.min(vw, vh) * 0.6);
  const s = Math.min(1, lado / L);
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
