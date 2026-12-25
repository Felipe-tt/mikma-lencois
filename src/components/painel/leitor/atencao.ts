import type { Caixa } from './janelas';

/**
 * Mapa de atenção: onde na imagem há cara de QR. A GPU divide o quadro em
 * MAPA_W x MAPA_H células e, em cada uma, lê 8 x 8 pontos e conta quantas
 * vezes o claro vira escuro na horizontal e na vertical. QR tem muitas
 * viradas nos dois sentidos, com contraste forte e metade escura; parede,
 * lençol liso e sombra não têm. Sai um número de 0 a 255 por célula (canal
 * R) e a nitidez da célula (canal G).
 *
 * Aqui, na CPU, o mapa (14 mil bytes) vira caixas: células acima do limiar
 * são juntadas com as vizinhas e cada grupo pequeno vira um "foco", uma
 * janela ampliada só ali (ver janelas.ts). É o que acha a etiqueta longe
 * fora do meio, que nenhuma janela fixa ampliaria a tempo.
 */
export const MAPA_W = 160;
export const MAPA_H = 90;

export const MAPA_FS = `#version 300 es
precision highp float;
uniform sampler2D t;
uniform vec2 cel; // tamanho de uma célula, em uv
out vec4 o;
float L(vec2 q) { return dot(texture(t, q).rgb, vec3(.299, .587, .114)); }
void main() {
  vec2 base = (gl_FragCoord.xy - .5) * cel;
  float v[64];
  float lo = 1., hi = 0., soma = 0.;
  for (int j = 0; j < 8; j++) for (int i = 0; i < 8; i++) {
    float l = L(base + cel * (vec2(float(i), float(j)) + .5) / 8.);
    v[j * 8 + i] = l; lo = min(lo, l); hi = max(hi, l); soma += l;
  }
  float faixa = hi - lo;
  float meio = (lo + hi) * .5;
  float th = 0., tv = 0., escuro = 0., nit = 0.;
  for (int j = 0; j < 8; j++) for (int i = 0; i < 8; i++) {
    float a = v[j * 8 + i];
    escuro += a < meio ? 1. : 0.;
    if (i > 0) { float b = v[j * 8 + i - 1]; th += (a < meio) != (b < meio) ? 1. : 0.; nit += abs(a - b); }
    if (j > 0) { float b = v[(j - 1) * 8 + i]; tv += (a < meio) != (b < meio) ? 1. : 0.; }
  }
  escuro /= 64.;
  float viradas = min(th, tv) / 20.;
  float ok = step(.16, faixa) * step(.2, escuro) * step(escuro, .8);
  // Nitidez só onde há contraste (em área lisa seria só ruído); 1/255 no mínimo marca "contou".
  float g = faixa > .12 ? max(clamp(nit / 56. / faixa * .5, 0., 1.), 1. / 255.) : 0.;
  o = vec4(clamp(viradas, 0., 1.) * ok, g, 0., 1.);
}`;

/** Células com nota acima disso contam (0 a 255). */
const LIMIAR = 110;
/** Grupo maior que isso (em células) é etiqueta perto, que a imagem inteira já lê, ou textura. */
const MAX_CELULAS_LADO = 12;
/** Quantos focos no máximo por mapa. */
const MAX_FOCOS = 4;

export interface Foco {
  caixa: Caixa;
  nota: number;
}

/**
 * Agrupa as células quentes (vizinhança de 8) e devolve os grupos pequenos,
 * em pixels do vídeo, do mais forte ao mais fraco. `ignorar`: caixas de
 * etiquetas já lidas e seguidas (não gastam foco).
 */
export function focosDoMapa(dados: Uint8Array, vw: number, vh: number, ignorar: Caixa[] = []): Foco[] {
  const W = MAPA_W,
    H = MAPA_H;
  const cw = vw / W,
    ch = vh / H;
  const visto = new Uint8Array(W * H);
  const pilha: number[] = [];
  const out: Foco[] = [];
  for (let p = 0; p < W * H; p++) {
    if (visto[p] || dados[p * 4] < LIMIAR) continue;
    let x0 = W,
      y0 = H,
      x1 = -1,
      y1 = -1,
      nota = 0,
      n = 0;
    visto[p] = 1;
    pilha.push(p);
    while (pilha.length) {
      const c = pilha.pop()!;
      const x = c % W,
        y = (c - x) / W;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      nota += dados[c * 4];
      n++;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx,
            ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const q = ny * W + nx;
          if (!visto[q] && dados[q * 4] >= LIMIAR) {
            visto[q] = 1;
            pilha.push(q);
          }
        }
      }
    }
    // Uma célula sozinha é ruído; grande demais é etiqueta perto ou estampa.
    if (n < 2 || x1 - x0 + 1 > MAX_CELULAS_LADO || y1 - y0 + 1 > MAX_CELULAS_LADO) continue;
    const caixa = { x: x0 * cw, y: y0 * ch, w: (x1 - x0 + 1) * cw, h: (y1 - y0 + 1) * ch };
    const cx = caixa.x + caixa.w / 2,
      cy = caixa.y + caixa.h / 2;
    if (
      ignorar.some(
        b => cx >= b.x - b.w * 0.25 && cx <= b.x + b.w * 1.25 && cy >= b.y - b.h * 0.25 && cy <= b.y + b.h * 1.25,
      )
    ) {
      continue;
    }
    out.push({ caixa, nota: nota / 255 });
  }
  out.sort((a, b) => b.nota - a.nota);
  return out.slice(0, MAX_FOCOS);
}

/** Nitidez média das células com contraste (canal G), de 0 a 1: cai muito quando o quadro borra. Null: imagem lisa demais para dizer. */
export function nitidez(dados: Uint8Array): number | null {
  let s = 0,
    n = 0;
  for (let p = 1; p < dados.length; p += 4) {
    if (dados[p]) {
      s += dados[p];
      n++;
    }
  }
  return n >= 40 ? s / n / 255 : null;
}
