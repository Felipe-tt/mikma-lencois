/**
 * Transforma um desenho (a máscara de uma letra ou do logo) em ponto cetim.
 * Do contorno sai, para cada pixel, a direção que atravessa o traço, e os
 * pontos são assentados um ao lado do outro caminhando pelo traço, como faz
 * a máquina de bordar. Conta pura, sem navegador: roda num worker
 * (pontos.worker.ts) e nos testes.
 */
export interface Desenho {
  /** Opacidade de cada pixel do desenho (0 a 255). */
  alfa: Uint8Array;
  w: number;
  h: number;
  /** Pixels do desenho por px de tela. */
  escala: number;
  /** Grossura da linha, em px de tela. */
  linha: number;
  /** Alcance (em pixels do desenho) em que a direção de um traço é a mesma. */
  raio: number;
  semente: number;
}

/** Cada ponto são 5 números: x1, y1, x2, y2 (pixels do desenho) e um acaso de 0 a 1. */
export const POR_PONTO = 5;

/** Para onde vai o ponto em cada pixel, e quanta certeza se tem disso (0 a 1). */
interface Campo {
  ang: Float32Array;
  certeza: Float32Array;
}

type Ponto = [number, number, number, number];

const INCLINACAO = 0.3; // o ponto entra levemente em diagonal
const GIRO = 0.14; // quanto a direção pode virar de um ponto para o outro
/**
 * Quanto a coluna pode alargar por ponto, num encontro (fração do passo). O
 * primeiro é o que fica melhor quase sempre; se sobrar buraco na letra, os
 * outros são tentados e fica o que tapou mais.
 */
const ABERTURAS = [0.5, 0.95, 0.25];

const aleatorio = (s: number) => () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;

/** Média em caixa, no lugar, nas duas direções. */
function borrar(a: Float32Array, w: number, h: number, r: number) {
  const b = new Float32Array(a.length);
  const n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = 0;
    for (let x = -r; x < w; x++) {
      if (x + r < w) s += a[o + x + r];
      if (x - r - 1 >= 0) s -= a[o + x - r - 1];
      if (x >= 0) b[o + x] = s / n;
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y < h; y++) {
      if (y + r < h) s += b[(y + r) * w + x];
      if (y - r - 1 >= 0) s -= b[(y - r - 1) * w + x];
      if (y >= 0) a[y * w + x] = s / n;
    }
  }
}

/** Distância de cada pixel de dentro até a borda (chanfro). */
function distancias(M: Uint8Array, w: number, h: number) {
  const D = new Float32Array(M.length);
  for (let i = 0; i < M.length; i++) D[i] = M[i] ? 1e4 : 0;
  const passa = (i: number, s: 1 | -1) => {
    if (!M[i]) return;
    D[i] = Math.min(D[i], D[i - s] + 1, D[i - s * w] + 1, D[i - s * (w + 1)] + 1.36, D[i - s * (w - 1)] + 1.36);
  };
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) passa(y * w + x, 1);
  for (let y = h - 2; y > 0; y--) for (let x = w - 2; x > 0; x--) passa(y * w + x, -1);
  return D;
}

/** Pedaços soltos e redondos (o pingo do i): marcados, porque ali a borda aponta para todo lado. */
function pingos(M: Uint8Array, D: Float32Array, w: number) {
  const visto = new Uint8Array(M.length);
  const pingo = new Uint8Array(M.length);
  for (let i = 0; i < M.length; i++) {
    if (!M[i] || visto[i]) continue;
    const pilha = [i];
    const parte: number[] = [];
    let maior = 0;
    visto[i] = 1;
    for (let j = pilha.pop(); j !== undefined; j = pilha.pop()) {
      parte.push(j);
      maior = Math.max(maior, D[j]);
      for (const k of [j - 1, j + 1, j - w, j + w]) {
        if (M[k] && !visto[k]) {
          visto[k] = 1;
          pilha.push(k);
        }
      }
    }
    if (parte.length < 5.2 * maior * maior) for (const j of parte) pingo[j] = 1;
  }
  return pingo;
}

/**
 * Para onde vai o ponto em cada pixel: o tensor das normais da borda,
 * espalhado para dentro. Onde os traços se encontram (o nó do R, do K) as
 * bordas discordam: ali vale a direção dos traços vizinhos bem definidos.
 */
function* direcoes({ alfa, w, h, raio }: Desenho, M: Uint8Array, D: Float32Array): Generator<undefined, Campo> {
  const N = M.length;
  const suave = new Float32Array(N);
  for (let i = 0; i < N; i++) suave[i] = alfa[i] / 255;
  borrar(suave, w, h, 1);
  const A = new Float32Array(N);
  const B = new Float32Array(N);
  const T = new Float32Array(N);
  for (let y = 1; y < h - 1; y++) {
    for (let i = y * w + 1; i < y * w + w - 1; i++) {
      const gx = suave[i + 1] - suave[i - 1];
      const gy = suave[i + w] - suave[i - w];
      A[i] = gx * gx - gy * gy;
      B[i] = 2 * gx * gy;
      T[i] = gx * gx + gy * gy;
    }
  }
  for (let k = 0; k < 3; k++) {
    for (const c of [A, B, T]) {
      yield;
      borrar(c, w, h, raio);
    }
  }
  // Certeza da direção: 1 num traço reto, perto de 0 num encontro.
  const certeza = new Float32Array(N);
  const Av = new Float32Array(N);
  const Bv = new Float32Array(N);
  const Pv = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (!M[i]) continue;
    const m = Math.hypot(A[i], B[i]);
    certeza[i] = m / (T[i] + 1e-12);
    const p = certeza[i] ** 6 * D[i];
    Av[i] = (A[i] / (m + 1e-12)) * p;
    Bv[i] = (B[i] / (m + 1e-12)) * p;
    Pv[i] = p;
  }
  yield;
  for (let k = 0; k < 2; k++) {
    for (const c of [Av, Bv, Pv]) {
      yield;
      borrar(c, w, h, Math.round(raio * 1.6));
    }
  }
  const pingo = pingos(M, D, w);
  const ang = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (!M[i]) continue;
    if (pingo[i]) {
      ang[i] = INCLINACAO;
      certeza[i] = 1;
      continue;
    }
    const m = Math.hypot(A[i], B[i]) + 1e-12;
    const t = Math.min(1, Math.max(0, (certeza[i] - 0.45) / 0.4));
    const a = (A[i] / m) * t + (Av[i] / (Pv[i] + 1e-12)) * (1 - t);
    const b = (B[i] / m) * t + (Bv[i] / (Pv[i] + 1e-12)) * (1 - t);
    ang[i] = 0.5 * Math.atan2(b, a) + INCLINACAO;
  }
  return { ang, certeza };
}

/** O bastidor: onde cada coluna de pontos já ocupa o pano. */
function bastidor(
  M: Uint8Array,
  D: Float32Array,
  { w, h, escala, linha, semente }: Desenho,
  campo: Campo,
  abertura: number,
) {
  const { ang, certeza } = campo;
  const passo = linha * escala * 0.8;
  const ocupado = new Int32Array(M.length);
  const rnd = aleatorio(semente);
  const em = (x: number, y: number) => (y | 0) * w + (x | 0);
  const dentro = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && M[em(x, y)] === 1;
  // Quem está ali é de outra coluna? (vizinhos da mesma coluna podem se tocar)
  const alheio = (i: number, id: number) => ocupado[i] !== 0 && Math.abs(ocupado[i] - id) > 9;

  /** Até onde o ponto vai, do meio para um lado, sem sair do traço nem entrar na coluna do vizinho. */
  const alcance = (x: number, y: number, dx: number, dy: number, id: number, limite: number) => {
    let t = 0;
    let cheio = 0;
    while (t < limite && dentro(x + dx * (t + 0.5), y + dy * (t + 0.5))) {
      if (alheio(em(x + dx * t, y + dy * t), id) && ++cheio > passo * 1.2) break;
      t += 0.5;
    }
    return t;
  };
  /** O lugar mais fundo por onde o ponto passaria: a meia largura do traço que está ali. */
  const miolo = (x: number, y: number, dx: number, dy: number, e: number, d: number) => {
    let maior = 0;
    for (let t = -e; t <= d; t += 1.5) maior = Math.max(maior, D[em(x + dx * t, y + dy * t)]);
    return maior;
  };
  const marcar = ([ax, ay, bx, by]: Ponto, id: number) => {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 1.5) + 1;
    const r = passo * 0.5;
    for (let k = 0; k <= n; k++) {
      const cx = ax + ((bx - ax) * k) / n;
      const cy = ay + ((by - ay) * k) / n;
      for (let y = Math.max(0, Math.round(cy - r)); y <= Math.min(h - 1, cy + r); y++) {
        for (let x = Math.max(0, Math.round(cx - r)); x <= Math.min(w - 1, cx + r); x++) ocupado[y * w + x] = id;
      }
    }
  };
  /** Caminha pelo traço assentando pontos, para um dos dois lados da partida. */
  const andar = (sx: number, sy: number, sentido: 1 | -1, base: number) => {
    const coluna: Ponto[] = [];
    let mx = sx;
    let my = sy;
    let a = ang[em(sx, sy)];
    let antes = 0;
    for (let k = 0; k < 900; k++) {
      const id = base + k * sentido;
      if (!dentro(mx, my) || alheio(em(mx, my), id)) break;
      let na = ang[em(mx, my)];
      while (na - a > Math.PI / 2) na -= Math.PI;
      while (na - a < -Math.PI / 2) na += Math.PI;
      a += Math.max(-GIRO, Math.min(GIRO, na - a));
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const teto = Math.max(5, D[em(mx, my)] * 3.1);
      let e = alcance(mx, my, -dx, -dy, id, teto);
      let d = alcance(mx, my, dx, dy, id, teto);
      // Num encontro de traços a largura salta: a coluna segue reta, com a
      // largura que já tinha, e o outro traço encosta nela.
      if (antes) {
        // Fio fino que chega num traço bem mais largo para na beira dele.
        if (miolo(mx, my, dx, dy, e, d) > antes * 1.35 + passo * 0.5) break;
        const solto = Math.max(0, certeza[em(mx, my)] - 0.8) * 10;
        e = Math.min(e, antes + passo * (abertura + solto));
        d = Math.min(d, antes + passo * (abertura + solto));
      }
      if (e + d < 0.8) break;
      const cx = mx + (dx * (d - e)) / 2;
      const cy = my + (dy * (d - e)) / 2;
      const L = (e + d) / 2;
      antes = L;
      const j1 = (rnd() - 0.4) * 0.8 * escala;
      const j2 = (rnd() - 0.4) * 0.8 * escala;
      const t = (rnd() - 0.5) * 0.05;
      const ux = Math.cos(a + t);
      const uy = Math.sin(a + t);
      const p: Ponto = [cx - ux * (L + j1), cy - uy * (L + j1), cx + ux * (L + j2), cy + uy * (L + j2)];
      marcar(p, id);
      coluna.push(p);
      mx = cx - dy * passo * sentido;
      my = cy + dx * passo * sentido;
    }
    return coluna;
  };
  return { ocupado, andar, passo, rnd };
}

const comprimento = (p: Ponto) => Math.hypot(p[2] - p[0], p[3] - p[1]);

/** Sobra curta vira sujeira: essas frestas ficam para a base, por baixo dos pontos. */
function vale(coluna: Ponto[], passo: number) {
  const maior = Math.max(0, ...coluna.map(comprimento));
  return maior > passo * 1.6 && maior * coluna.length > passo * 13;
}

/** Pixels da letra que nenhum ponto cobriu, contando só os do miolo da falha (a beirada sempre sobra). */
function buraco(M: Uint8Array, coberto: Uint8Array, w: number, h: number, passo: number) {
  const nu = M.map((v, i) => (v && !coberto[i] ? 1 : 0));
  return distancias(nu, w, h).reduce((n, d) => n + (d > passo * 0.75 ? 1 : 0), 0);
}

/** Uma tentativa: enche a letra de colunas e diz quanto ficou descoberto. */
function* assentar(
  desenho: Desenho,
  M: Uint8Array,
  D: Float32Array,
  campo: Campo,
  partidas: number[],
  abertura: number,
) {
  const { w, h } = desenho;
  const { ocupado, andar, passo, rnd } = bastidor(M, D, desenho, campo, abertura);
  const colunas: Ponto[][] = [];
  const boas = new Set<number>();
  let serie = 0;
  let vistos = 0;
  for (const i of partidas) {
    if (!(++vistos & 1023)) yield;
    if (ocupado[i]) continue;
    if (!(serie & 7)) yield;
    const sx = (i % w) + 0.5;
    const sy = ((i / w) | 0) + 0.5;
    const base = ++serie * 4000;
    const volta = andar(sx, sy, -1, base).reverse();
    const coluna = volta.concat(andar(sx, sy, 1, base).slice(volta.length ? 1 : 0));
    if (!coluna.length || !vale(coluna, passo)) continue;
    colunas.push(coluna);
    boas.add(serie);
  }
  yield;
  const coberto = Uint8Array.from(ocupado, id => (boas.has(Math.round(id / 4000)) ? 1 : 0));
  return { colunas, rnd, falta: buraco(M, coberto, w, h, passo), passo };
}

/**
 * Assenta os pontos. É um gerador: sem worker, quem chama devolve a vez ao
 * navegador a cada `yield` (planejar.ts).
 */
export function* pontear(desenho: Desenho): Generator<undefined, Float32Array> {
  const { alfa, w, h } = desenho;
  const M = new Uint8Array(w * h);
  // A moldura de 1 pixel fica de fora: ninguém precisa testar a beirada.
  for (let y = 1; y < h - 1; y++) for (let i = y * w + 1; i < y * w + w - 1; i++) M[i] = alfa[i] > 110 ? 1 : 0;
  yield;
  const D = distancias(M, w, h);
  yield;
  const campo = yield* direcoes(desenho, M, D);
  // Começa pelo miolo dos traços largos e retos, longe dos encontros, onde a
  // direção é certa (baldes em vez de ordenar milhares de pixels).
  const baldes: number[][] = Array.from({ length: 400 }, () => []);
  for (let i = 0; i < M.length; i++) {
    if (D[i] > 0.9) baldes[399 - Math.min(399, (D[i] * 12 * campo.certeza[i] ** 1.5) | 0)].push(i);
  }
  const partidas = baldes.flat();
  let melhor = yield* assentar(desenho, M, D, campo, partidas, ABERTURAS[0]);
  for (const abertura of ABERTURAS.slice(1)) {
    if (melhor.falta <= melhor.passo ** 2) break;
    const outra = yield* assentar(desenho, M, D, campo, partidas, abertura);
    if (outra.falta < melhor.falta) melhor = outra;
  }
  const { colunas, rnd } = melhor;
  // Borda da esquerda para a direita, coluna por coluna.
  const comeco = (c: Ponto[]) => Math.min(c[0][0], c[c.length - 1][0]);
  colunas.sort((p, q) => comeco(p) - comeco(q));
  const saida = new Float32Array(colunas.reduce((n, c) => n + c.length, 0) * POR_PONTO);
  let k = 0;
  for (const coluna of colunas) {
    if (coluna[0][0] > coluna[coluna.length - 1][0]) coluna.reverse();
    for (const [x1, y1, x2, y2] of coluna) {
      // Vai e volta: um ponto começa onde o outro terminou.
      saida.set((k / POR_PONTO) % 2 ? [x2, y2, x1, y1, rnd()] : [x1, y1, x2, y2, rnd()], k);
      k += POR_PONTO;
    }
  }
  return saida;
}
