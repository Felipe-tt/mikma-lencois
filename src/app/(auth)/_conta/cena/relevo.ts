import type { Retangulo } from './luz';
import type { Medidas } from './medidas';

/**
 * O relevo do lençol, numa grade pequena (a placa de vídeo só ilumina): as
 * dobras, o que o dedo afundou, o ar da chegada e o amassado miúdo que fica
 * quando a folha de cima sai. Cada prega nasce de um ponto onde o pano está
 * preso, fora da tela, e abre em leque.
 */
type Prega = readonly number[];
// x, y (fração da janela) de onde sai, ângulo, comprimento, largura, altura, curva, assimetria
const EM_PE: Prega[] = [
  [1.08, -0.06, 2.02, 330, 25, 17, 0.16, 1.7],
  [1.1, -0.05, 2.36, 420, 34, 27, 0.14, 1.9],
  [1.12, -0.03, 2.66, 330, 24, 15, -0.12, 1.6],
  [1.1, 0.16, 2.52, 260, 24, 14, 0.15, 1.7],
  [0.55, -0.06, 1.86, 170, 17, 9, 0.12, 1.5],
  [-0.1, 1.05, -0.3, 420, 32, 24, -0.12, 1.8],
  [-0.1, 1.03, -0.62, 330, 24, 15, 0.14, 1.6],
  [-0.08, 1.06, -0.06, 400, 24, 15, -0.1, 1.5],
  [1.1, 0.92, -2.6, 210, 22, 12, -0.14, 1.6],
  [-0.1, 0.62, 0.5, 130, 18, 8, 0.16, 1.5],
  [1.1, 0.5, 2.5, 130, 18, 8, 0.12, 1.5],
];
const DE_LADO: Prega[] = [
  [1.05, -0.1, 1.98, 640, 40, 27, 0.15, 1.7],
  [1.05, -0.08, 2.3, 1050, 62, 50, 0.1, 1.9],
  [1.06, -0.06, 2.58, 1000, 46, 33, -0.1, 1.7],
  [1.06, 0.06, 2.8, 700, 36, 22, 0.12, 1.6],
  [1.06, 0.44, 2.62, 620, 46, 29, 0.14, 1.8],
  [1.05, 0.62, 2.92, 560, 34, 18, -0.12, 1.6],
  [0.46, 1.1, -0.52, 900, 58, 42, -0.12, 1.9],
  [0.45, 1.08, -0.82, 620, 36, 21, 0.14, 1.6],
  [0.5, 1.12, -0.22, 760, 44, 27, -0.08, 1.7],
  [-0.05, 1.08, -0.4, 520, 48, 28, 0.12, 1.7],
  [-0.05, 1.05, -0.72, 380, 34, 16, 0.12, 1.6],
  [-0.05, -0.08, 0.62, 560, 46, 24, -0.14, 1.7],
  [-0.04, -0.06, 0.3, 620, 36, 17, 0.1, 1.6],
  [0.52, -0.1, 1.72, 420, 34, 16, 0.14, 1.6],
];

const { abs, min, max, sin, cos, sqrt, exp, round, ceil, floor, atan2 } = Math;
const semente = (n: number) => {
  const s = sin(n * 127.1 + 11.7) * 43758.5453;
  return s - floor(s);
};
const limite = (v: number, a: number, b: number) => min(b, max(a, v));
const suave = (a: number, b: number, v: number) => {
  const t = limite((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Distância de um ponto até o retângulo (0 dentro dele). */
const ate = (r: Retangulo, x: number, y: number, kx = 1) =>
  sqrt((max(r.x - x, x - r.x - r.w, 0) * kx) ** 2 + max(r.y - y, y - r.y - r.h, 0) ** 2);

/** Quantos arranjos de dobras existem: cada folha virada cai de um jeito. */
export const ARRANJOS = 4;
/** Quanto dura o ar que corre por baixo na chegada. */
export const CHEGADA = 1700;

export function criarRelevo(m: Medidas, luz: readonly number[]) {
  const { W, H, V, largo } = m;
  const casa = max(largo ? 6 : 4, sqrt((W * H) / 36000));
  const gx = ceil(W / casa) + 2;
  const gy = ceil(H / casa) + 2;
  const n = gx * gy;
  const campo = () => new Float32Array(n);
  const [altura, fundos, tmp] = [campo(), campo(), campo()];
  let dedo = campo();
  let novoDedo = campo();
  const inclinacao = new Uint8Array(n * 4);
  const extra = new Uint8Array(n * 4);

  /** Uma conta por casa da grade. */
  function cada(f: (x: number, y: number, k: number) => void) {
    for (let j = 0, k = 0; j < gy; j++) for (let i = 0; i < gx; i++, k++) f(i * casa, j * casa, k);
  }

  /** Quanto de dobra cabe em cada ponto: pouco onde há texto, etiqueta ou link. */
  function calma({ forma, etiqueta: e, links }: Medidas) {
    const c = campo();
    const piso = largo ? 0.12 : 0.13;
    // No celular a etiqueta fica no pé das pregas: o liso passa um pouco da borda dela.
    const folga = largo ? 0.62 : 0.74;
    const area = { x: forma.x, y: forma.y + 6, w: forma.w, h: forma.h - 16 };
    cada((x, y, k) => {
      const ex = (x - e.x - e.w / 2) / (e.w * folga);
      const ey = (y - e.y - e.h / 2) / (e.h * folga);
      let v = piso + (1 - piso) * suave(-10, largo ? 150 : 60, ate(area, x, y, largo ? 1 : 1.6));
      v *= 1 - (largo ? 0.78 : 0.88) * exp(-(ex ** 4) - ey ** 4);
      for (const l of links) v *= 0.3 + 0.7 * suave(0, largo ? 130 : 64, ate(l, x, y));
      c[k] = v;
    });
    return c;
  }

  /** As pregas grandes e, em cima de cada uma, outra menor que sai dela. */
  function pregas(v: number) {
    const ex = largo ? W / 1440 : W / 390;
    const larg = sqrt(ex);
    const f = (largo ? DE_LADO : EM_PE).map((d, i) => {
      const r = (s: number) => (semente(i * 7 + s + v * 31) - 0.5) * (v ? 2 : 0);
      return {
        x: d[0] * W + r(2) * W * 0.04,
        y: d[1] * V + r(3) * V * 0.03,
        ang: d[2] + r(1) * 0.14,
        longo: d[3] * ex * (1 + r(4) * 0.2),
        larg: d[4] * larg * 0.8 * (1 + r(5) * 0.2),
        alt: d[5] * larg * (largo ? 1.55 : 1.85) * (1 + r(6) * 0.25),
        curva: d[6] + r(7) * 0.08,
        lado: d[7],
        fase: semente(i + v * 5) * 6,
      };
    });
    const maiores = f.length;
    for (let i = 0; i < maiores * 2; i++) {
      const o = f[i % maiores];
      const z = semente(i * 3.1 + v * 9);
      const z2 = semente(i * 5.7 + v * 3 + 1);
      const em = o.longo * (0.12 + 0.5 * z2);
      const fora = o.larg * (z - 0.5) * 6;
      f.push({
        x: o.x + cos(o.ang) * em - sin(o.ang) * fora,
        y: o.y + sin(o.ang) * em + cos(o.ang) * fora,
        ang: o.ang + (z - 0.5) * 0.9,
        longo: o.longo * (0.28 + 0.3 * z),
        larg: o.larg * (0.24 + 0.16 * z2),
        alt: o.alt * (0.13 + 0.13 * z),
        curva: (z2 - 0.5) * 0.4,
        lado: 1.4,
        fase: z * 6,
      });
    }
    return f;
  }

  /** Um arranjo inteiro de dobras, ainda sem descontar o texto (calma). */
  function dobrar(v: number) {
    const out = campo();
    const M = largo ? 1 : 0.62;
    cada((x, y, k) => {
      const wx = x + 40 * M * sin((y * 0.0061) / M + v);
      const wy = y + 34 * M * sin((x * 0.0072) / M + 1.3 * v);
      out[k] =
        7 * M * sin((wx * 0.0068) / M + (wy * 0.0041) / M + 0.6) +
        4.5 * M * sin((wy * 0.0112) / M - (wx * 0.0062) / M + 2.1 + v) +
        1.5 * M * sin((wx * 0.021) / M + (wy * 0.016) / M + v * 2) +
        1.1 * M * sin((wy * 0.031) / M - (wx * 0.019) / M);
    });
    for (const f of pregas(v)) {
      const [c, s] = [cos(f.ang), sin(f.ang)];
      let [x0, x1, y0, y1] = [1e9, -1e9, 1e9, -1e9];
      // Cada prega só visita a caixa em volta dela.
      for (let i = 0; i <= 8; i++) {
        const z = i / 8;
        const anda = z * f.longo;
        const desvia = f.curva * anda * z;
        const folga = f.larg * (0.42 + 0.85 * z) * 4.2 * f.lado + f.larg * 0.45;
        const [bx, by] = [f.x + c * anda - s * desvia, f.y + s * anda + c * desvia];
        [x0, x1] = [min(x0, bx - folga), max(x1, bx + folga)];
        [y0, y1] = [min(y0, by - folga), max(y1, by + folga)];
      }
      const [i0, i1] = [max(0, floor(x0 / casa)), min(gx - 1, ceil(x1 / casa))];
      const [j0, j1] = [max(0, floor(y0 / casa)), min(gy - 1, ceil(y1 / casa))];
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const a = i * casa - f.x;
          const b = j * casa - f.y;
          const anda = a * c + b * s;
          const tl = anda / f.longo;
          if (tl > 1 || tl < 0) continue;
          const w = f.larg * (0.42 + 0.85 * tl);
          const e =
            b * c -
            a * s -
            f.curva * anda * tl -
            f.larg * (0.3 * sin((anda * 0.013) / M + f.fase) + 0.12 * sin((anda * 0.041) / M + f.fase * 2));
          const q = e / (e > 0 ? w * f.lado : w * 0.85);
          if (abs(q) > 4.2) continue;
          // Crista fina, um lado mais em pé, e o vale largo ao pé dela.
          const cai = tl ** 0.35 * (1 - tl) ** 1.1 * 1.55;
          const p = 1 + q * q * 0.9;
          const vale = (e + w * 1.7) / (w * 0.8);
          out[j * gx + i] += f.alt * cai * (0.42 * exp(-q * q) + 0.58 / (p * sqrt(p)) - 0.3 * exp(-vale * vale));
        }
      }
    }
    return out;
  }

  /** O pano como fica embaixo do texto de um passo. */
  function assentar(cru: Float32Array, onde: Medidas) {
    const c = calma(onde);
    const e = onde.etiqueta;
    const out = campo();
    cada((x, y, k) => {
      out[k] = cru[k] * c[k];
      // A costura da etiqueta repuxa o pano em volta.
      const d = max(e.x - x, x - e.x - e.w, e.y - y, y - e.y - e.h);
      if (d > 26) return;
      const ao = max(e.y - y, y - e.y - e.h) > max(e.x - x, x - e.x - e.w) ? x : y;
      const irr = sin(ao * 0.071 + e.y * 0.1) * 0.6 + sin(ao * 0.147 + e.x) * 0.4;
      out[k] += 2.4 * (suave(4, -9, d) - 0.35 * exp((-d * d) / 40)) + 0.82 * exp((-(d - 9) * (d - 9)) / 90) * irr;
    });
    return { h: out, calma: c };
  }

  /** Vincos miúdos que a folha de cima deixa quando sai e que somem sozinhos. */
  function amassado() {
    const M = largo ? 1.5 : 1;
    const out = campo();
    cada((x, y, k) => {
      const [a, b] = [x / M, y / M];
      const r = (p: number) => exp(-(p * p) * 5);
      out[k] =
        M *
        (2.6 * r(sin(a * 0.017 + b * 0.031 + 1.4 * sin(b * 0.011 + 1))) +
          2.1 * r(sin(a * 0.036 - b * 0.021 + 1.7 * sin(a * 0.013))) +
          1.2 * sin(a * 0.052 + b * 0.034 + 2 * sin(b * 0.021)));
    });
    return out;
  }

  /** O dedo (ou o mouse) afunda o pano; se anda, junta uma prega na frente. */
  function apertar(x: number, y: number, f: number, vx: number, vy: number) {
    const raio = largo ? 78 : 58;
    const v = sqrt(vx * vx + vy * vy);
    const a = min(1, v / 14);
    const [nx, ny] = v ? [vx / v, vy / v] : [0, 0];
    const R = raio * 2.6;
    // A última casa de cada lado fica fora: relaxar() não chega nela.
    const [i0, i1] = [max(1, floor((x - R) / casa)), min(gx - 2, ceil((x + R) / casa))];
    const [j0, j1] = [max(1, floor((y - R) / casa)), min(gy - 2, ceil((y + R) / casa))];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dx = i * casa - x;
        const dy = j * casa - y;
        const r2 = (dx * dx + dy * dy) / (raio * raio);
        if (r2 > 6.7) continue;
        const pr = (dx * nx + dy * ny - raio * 1.15) / (raio * 0.42);
        const la = dy * nx - dx * ny;
        const alvo =
          -f * exp(-r2 * 1.5) +
          a * f * 0.85 * exp(-pr * pr - (la * la) / (raio * raio * 1.7)) +
          f * 0.17 * exp(-((r2 - 1.6) ** 2)) * cos(atan2(dy, dx) * 7 + x * 0.03);
        const k = j * gx + i;
        dedo[k] += (alvo - dedo[k]) * 0.42 * exp(-r2 * 0.2);
      }
    }
  }
  /** Sem mola: algodão não quica, volta devagar. Diz se ainda há o que mexer. */
  function relaxar(dt: number) {
    const kd = min(0.23, dt * 5.5) * 0.35;
    const ks = exp(-dt / 1.5);
    let m2 = 0;
    for (let y = 1; y < gy - 1; y++) {
      for (let x = 1, k = y * gx + 1; x < gx - 1; x++, k++) {
        let d = dedo[k];
        d = (d + kd * (dedo[k - 1] + dedo[k + 1] + dedo[k - gx] + dedo[k + gx] - 4 * d)) * ks;
        if (abs(d) < 0.01) d = 0;
        novoDedo[k] = d;
        m2 = max(m2, abs(d));
      }
    }
    [dedo, novoDedo] = [novoDedo, dedo];
    if (m2 > 0.06) return true;
    dedo.fill(0);
    return false;
  }

  /** A página abre como quem estende o lençol: o ar corre por baixo até o pé e assenta. */
  function soprar(q: number, macio: Float32Array) {
    const [dx, dy] = [-0.52, 0.854];
    const anda = 1 - (1 - q) ** 1.7;
    const ini = W * dx - V * 0.3;
    const f = ini + (V * dy + V * 0.55 - ini) * anda;
    const longo = V * (largo ? 0.21 : 0.17);
    const am = V * (largo ? 0.125 : 0.092) * (1 - q) ** 0.55;
    cada((x, y, k) => {
      const t = x * dy - y * dx;
      const d = (x * dx + y * dy - f - 26 * sin(t * 0.008 + 1) - 12 * sin(t * 0.021)) / longo;
      if (d > 3.6 || d < -7) return;
      const cauda = d < 0 ? 0.34 * (1 - exp(-d * d)) * exp(d * 0.5) * sin(d * 2.7 + t * 0.006) : 0;
      const on = exp(-d * d * (d > 0 ? 1.35 : 1)) + cauda + 0.1 * exp(-d * d * 0.5) * sin(t * 0.022 + d * 1.4);
      altura[k] += am * on * (0.35 + 0.65 * macio[k]);
    });
  }

  function borrar(r: number) {
    const w = 2 * r + 1;
    for (let y = 0; y < gy; y++) {
      const o = y * gx;
      let s = altura[o] * (r + 1);
      for (let i = 1; i <= r; i++) s += altura[o + min(i, gx - 1)];
      for (let x = 0; x < gx; x++) {
        tmp[o + x] = s / w;
        s += altura[o + min(x + r + 1, gx - 1)] - altura[o + max(x - r, 0)];
      }
    }
    for (let x = 0; x < gx; x++) {
      let s = tmp[x] * (r + 1);
      for (let i = 1; i <= r; i++) s += tmp[x + min(i, gy - 1) * gx];
      for (let y = 0; y < gy; y++) {
        fundos[y * gx + x] = s / w;
        s += tmp[x + min(y + r + 1, gy - 1) * gx] - tmp[x + max(y - r, 0) * gx];
      }
    }
  }

  /** Inclinação, fundo de vale e sombra própria de cada casa, no formato que a placa lê. */
  function inclinar() {
    borrar(max(2, round((largo ? 46 : 26) / casa)));
    const ln = sqrt(luz[0] ** 2 + luz[1] ** 2);
    const [lx, ly, sobe] = [luz[0] / ln, luz[1] / ln, luz[2] / ln];
    const P = largo ? 2.2 : 2;
    const i2 = 1 / (2 * casa);
    for (let y = 0, k = 0; y < gy; y++) {
      for (let x = 0; x < gx; x++, k++) {
        const h = altura[k];
        const sx = (altura[x < gx - 1 ? k + 1 : k] - altura[x ? k - 1 : k]) * i2;
        const sy = (altura[y < gy - 1 ? k + gx : k] - altura[y ? k - gx : k]) * i2;
        // Caminha na direção da luz e vê se alguma dobra tampa.
        let so = 0;
        for (let p = 1; p < 7; p++) {
          const qx = floor(x + lx * p * P + 0.5);
          const qy = floor(y + ly * p * P + 0.5);
          if (qx < 0 || qy < 0 || qx >= gx || qy >= gy) break;
          so = max(so, altura[qy * gx + qx] - h - sobe * 0.82 * p * P * casa);
        }
        const X = limite((sx * 0.25 + 0.5) * 65535, 0, 65535);
        const Y = limite((sy * 0.25 + 0.5) * 65535, 0, 65535);
        const k4 = k * 4;
        inclinacao[k4] = X >> 8;
        inclinacao[k4 + 1] = X & 255;
        inclinacao[k4 + 2] = Y >> 8;
        inclinacao[k4 + 3] = Y & 255;
        extra[k4] = limite(h * 1.2 + 110, 0, 255);
        extra[k4 + 1] = 255 * limite(0.5 - (fundos[k] - h) * (largo ? 0.011 : 0.018), 0, 1);
        extra[k4 + 2] = 255 * exp(-so * (largo ? 0.16 : 0.26));
        extra[k4 + 3] = 255;
      }
    }
  }

  return {
    gx,
    gy,
    casa,
    /** Inclinação em x e y (16 bits cada) e altura, fundo de vale e sombra. */
    inclinacao,
    extra,
    dobrar,
    assentar,
    amassado,
    apertar,
    relaxar,
    esquecerDedo: () => dedo.fill(0),
    /** Junta tudo o que mexe no pano agora. `chegada`: 0 a 1 (1 = já assentou). */
    compor(
      { h, calma: c }: { h: Float32Array; calma: Float32Array },
      miudo: Float32Array | null,
      quanto: number,
      chegada: number,
    ) {
      for (let k = 0; k < n; k++) altura[k] = h[k] + dedo[k];
      if (miudo && quanto > 0) for (let k = 0; k < n; k++) altura[k] += miudo[k] * quanto * (0.45 + 0.55 * c[k]);
      if (chegada < 1) soprar(chegada, c);
      inclinar();
    },
    /** Quanto o dedo pode afundar neste ponto. */
    folga: (c: Float32Array, x: number, y: number) =>
      c[limite(round(y / casa), 0, gy - 1) * gx + limite(round(x / casa), 0, gx - 1)],
  };
}
export type Relevo = ReturnType<typeof criarRelevo>;
