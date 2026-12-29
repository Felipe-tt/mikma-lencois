/**
 * As dobras do lençol, calculadas numa grade pequena (a placa de vídeo só
 * ilumina). Cada prega nasce de um ponto onde o pano está preso, fora da
 * tela, e abre em leque; a sombra de uma dobra na outra segue a luz da
 * janela. Só refaz quando a página muda de tamanho (contas.worker.ts).
 */
export interface Pano {
  /** Largura e altura da página, em px. */
  W: number;
  H: number;
  /** Altura da janela: é ela que dá o tamanho das pregas. */
  V: number;
  largo: boolean;
  /** Direção da luz: x, y e altura. */
  luz: readonly number[];
}
export interface Relevo {
  gx: number;
  gy: number;
  /** Lado de cada casa da grade, em px. */
  casa: number;
  /** Inclinação em x e y, 16 bits cada. */
  inclinacao: Uint8Array;
  /** Altura, fundo de vale e sombra. */
  altura: Uint8Array;
}

// x, y (fração da janela) de onde sai, ângulo, comprimento, largura, altura, curva, assimetria
type Prega = readonly number[];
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

interface Vinco {
  x: number;
  y: number;
  c: number;
  s: number;
  longo: number;
  larg: number;
  alt: number;
  curva: number;
  lado: number;
  fase: number;
}
const { abs, min, max, sin, cos, sqrt, exp } = Math;
const semente = (n: number) => {
  const s = sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};
const limite = (v: number, a: number, b: number) => min(b, max(a, v));

/** As pregas grandes e, em cima de cada uma, duas menores que saem dela. */
function vincos({ W, V, largo }: Pano): Vinco[] {
  const base = largo ? DE_LADO : EM_PE;
  const ex = largo ? W / 1440 : W / 390;
  const larg = sqrt(ex);
  const grandes = base.map<Vinco>((d, i) => ({
    x: d[0] * W,
    y: d[1] * V,
    c: cos(d[2]),
    s: sin(d[2]),
    longo: d[3] * ex,
    larg: d[4] * larg * 0.8,
    alt: d[5] * larg * (largo ? 1.55 : 1.85),
    curva: d[6],
    lado: d[7],
    fase: semente(i) * 6,
  }));
  const pequenas = Array.from({ length: base.length * 2 }, (_, i): Vinco => {
    const o = grandes[i % base.length];
    const z = semente(i * 3.1);
    const z2 = semente(i * 5.7 + 1);
    const ang = Math.atan2(o.s, o.c) + (z - 0.5) * 0.9;
    const em = o.longo * (0.12 + 0.5 * z2);
    const ao = o.larg * (z - 0.5) * 6;
    return {
      x: o.x + o.c * em - o.s * ao,
      y: o.y + o.s * em + o.c * ao,
      c: cos(ang),
      s: sin(ang),
      longo: o.longo * (0.28 + 0.3 * z),
      larg: o.larg * (0.24 + 0.16 * z2),
      alt: o.alt * (0.13 + 0.13 * z),
      curva: (z2 - 0.5) * 0.4,
      lado: 1.4,
      fase: z * 6,
    };
  });
  return [...grandes, ...pequenas];
}

/** A caixa da grade que a prega alcança: só ela é visitada. */
function caixa(f: Vinco, casa: number, gx: number, gy: number) {
  let [x0, x1, y0, y1] = [1e9, -1e9, 1e9, -1e9];
  for (let n = 0; n <= 8; n++) {
    const z = n / 8;
    const c = z * f.longo;
    const of = f.curva * c * z;
    const fo = f.larg * (0.42 + 0.85 * z) * 4.2 * f.lado + f.larg * 0.45;
    const bx = f.x + f.c * c - f.s * of;
    const by = f.y + f.s * c + f.c * of;
    [x0, x1, y0, y1] = [min(x0, bx - fo), max(x1, bx + fo), min(y0, by - fo), max(y1, by + fo)];
  }
  const casas = (v: number, n: number) => limite(v / casa, 0, n);
  return [
    Math.floor(casas(x0, gx)),
    Math.ceil(casas(x1, gx - 1)),
    Math.floor(casas(y0, gy)),
    Math.ceil(casas(y1, gy - 1)),
  ];
}

function somar(H: Float32Array, f: Vinco, casa: number, gx: number, gy: number, m: number) {
  const [x0, x1, y0, y1] = caixa(f, casa, gx, gy);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const a = x * casa - f.x;
      const b = y * casa - f.y;
      const c = a * f.c + b * f.s;
      const t = c / f.longo;
      if (t > 1 || t < 0) continue;
      const w = f.larg * (0.42 + 0.85 * t);
      const torce = 0.3 * sin((c * 0.013) / m + f.fase) + 0.12 * sin((c * 0.041) / m + f.fase * 2);
      const e = -a * f.s + b * f.c - f.curva * c * t - f.larg * torce;
      const s = e / (e > 0 ? w * f.lado : w * 0.85);
      if (abs(s) > 4.2) continue;
      // Crista fina, um lado mais em pé, e o vale largo ao pé dela.
      const cai = t ** 0.35 * (1 - t) ** 1.1 * 1.55;
      const p = 1 + s * s * 0.9;
      const vale = (e + w * 1.7) / (w * 0.8);
      H[y * gx + x] += f.alt * cai * (0.42 * exp(-s * s) + 0.58 / (p * sqrt(p)) - 0.3 * exp(-vale * vale));
    }
  }
}

/** Média móvel nos dois sentidos: custo fixo, qualquer raio. */
function borrar(de: Float32Array, gx: number, gy: number, r: number) {
  const meio = new Float32Array(de.length);
  const fim = new Float32Array(de.length);
  const passar = (a: Float32Array, b: Float32Array, n: number, passo: number, linhas: number, entre: number) => {
    for (let l = 0; l < linhas; l++) {
      const o = l * entre;
      let s = a[o] * (r + 1);
      for (let i = 1; i <= r; i++) s += a[o + min(i, n - 1) * passo];
      for (let i = 0; i < n; i++) {
        b[o + i * passo] = s / (2 * r + 1);
        s += a[o + min(i + r + 1, n - 1) * passo] - a[o + max(i - r, 0) * passo];
      }
    }
  };
  passar(de, meio, gx, 1, gy, gx);
  passar(meio, fim, gy, gx, gx, 1);
  return fim;
}

/** Ondulação larga do pano solto, sem prega nenhuma. */
function ondular(H: Float32Array, casa: number, gx: number, m: number) {
  for (let k = 0; k < H.length; k++) {
    const px = ((k % gx) * casa) / m;
    const py = (Math.floor(k / gx) * casa) / m;
    const x = px + 40 * sin(py * 0.0061);
    const y = py + 34 * sin(px * 0.0072);
    H[k] =
      m *
      (7 * sin(x * 0.0068 + y * 0.0041 + 0.6) +
        4.5 * sin(y * 0.0112 - x * 0.0062 + 2.1) +
        1.5 * sin(x * 0.021 + y * 0.016) +
        1.1 * sin(y * 0.031 - x * 0.019));
  }
}

/** Caminha na direção da luz e devolve quanto uma dobra tampa este ponto. */
function tampado(H: Float32Array, x: number, y: number, gx: number, gy: number, passo: number[], sobe: number) {
  const h = H[y * gx + x];
  let so = 0;
  for (let p = 1; p < 7; p++) {
    const qx = Math.floor(x + passo[0] * p + 0.5);
    const qy = Math.floor(y + passo[1] * p + 0.5);
    if (qx < 0 || qy < 0 || qx >= gx || qy >= gy) break;
    so = max(so, H[qy * gx + qx] - h - sobe * p);
  }
  return so;
}

/** Vai em fatias: quem chama fora do worker pode devolver a vez ao navegador entre elas. */
export function* dobrar(pano: Pano): Generator<undefined, Relevo> {
  const { W, H: alto, largo, luz } = pano;
  const casa = max(largo ? 6 : 4, sqrt((W * alto) / 36000));
  const gx = Math.ceil(W / casa) + 2;
  const gy = Math.ceil(alto / casa) + 2;
  const m = largo ? 1 : 0.62;
  const H = new Float32Array(gx * gy);
  ondular(H, casa, gx, m);
  yield;
  for (const f of vincos(pano)) {
    somar(H, f, casa, gx, gy, m);
    yield;
  }
  const fundo = borrar(H, gx, gy, max(2, Math.round((largo ? 46 : 26) / casa)));
  yield;
  const inclinacao = new Uint8Array(gx * gy * 4);
  const altura = new Uint8Array(gx * gy * 4);
  const rumo = Math.hypot(luz[0], luz[1]);
  const largura = largo ? 2.2 : 2;
  const passo = [(luz[0] / rumo) * largura, (luz[1] / rumo) * largura];
  const sobe = (luz[2] / rumo) * 0.82 * largura * casa;
  const bytes = (v: number) => limite((v * 0.25 + 0.5) * 65535, 0, 65535) | 0;
  for (let y = 0; y < gy; y++) {
    for (let x = 0; x < gx; x++) {
      const k = y * gx + x;
      const sx = bytes((H[x < gx - 1 ? k + 1 : k] - H[x ? k - 1 : k]) / (2 * casa));
      const sy = bytes((H[y < gy - 1 ? k + gx : k] - H[y ? k - gx : k]) / (2 * casa));
      const so = tampado(H, x, y, gx, gy, passo, sobe);
      const oc = limite(0.5 - (fundo[k] - H[k]) * (largo ? 0.011 : 0.018), 0, 1);
      inclinacao.set([sx >> 8, sx & 255, sy >> 8, sy & 255], k * 4);
      altura.set([limite(H[k] * 1.2 + 110, 0, 255), oc * 255, 255 * exp(-so * (largo ? 0.16 : 0.26)), 255], k * 4);
    }
    if (y % 16 === 15) yield;
  }
  return { gx, gy, casa, inclinacao, altura };
}
