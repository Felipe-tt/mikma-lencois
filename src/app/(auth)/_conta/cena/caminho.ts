/**
 * O caminho da linha: uma linha só, da beirada da tela até a etiqueta,
 * passando pelo campo do passo. Contas puras (caminho.test.ts).
 */
export interface Pt {
  x: number;
  y: number;
}
export const pt = (x: number, y: number): Pt => ({ x, y });
export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const entre = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * ponto: costura reta. solta: linha deitada no pano. campo: esticada embaixo
 * do campo. dentro: por baixo da etiqueta (não aparece).
 */
export interface Trecho {
  tipo: 'ponto' | 'solta' | 'campo' | 'dentro';
  a: Pt;
  b: Pt;
  c1?: Pt;
  c2?: Pt;
  L: number;
}

export interface Medidas {
  W: number;
  H: number;
  /** Etiqueta ao lado do formulário (e não em cima dele). */
  largo: boolean;
  /** Altura da barra do lençol, onde a costura reta passa. */
  barra: number;
  etiqueta: { x: number; y: number; w: number; h: number; vies: number };
  /** Ponto da etiqueta (com a inclinação dela) em px da página. */
  naEtiqueta: (u: number, v: number) => Pt;
}

export interface Campo {
  x0: number;
  x1: number;
  y: number;
}

export interface Destino {
  /** fim: costura a etiqueta. nome: do campo até o bordado. campo: para no campo (ou espera na margem). */
  tipo: 'fim' | 'nome' | 'campo';
  campo: Campo | null;
  /** Onde o nome começa a ser bordado (só no destino "nome"). */
  inicio: Pt;
}

function trecho(tipo: Trecho['tipo'], a: Pt, b: Pt, c1?: Pt, c2?: Pt): Trecho {
  const L = tipo === 'dentro' ? 40 : dist(a, b) * (c1 ? 1.08 : 1);
  return { tipo, a, b, c1, c2, L };
}

/** Etiqueta em cima do formulário (celular e tablet em pé). */
function tracarEmPe(m: Medidas, { tipo, campo: c, inicio }: Destino) {
  const { W, barra: y, etiqueta: e, naEtiqueta } = m;
  const s1 = pt(11, y);
  const S = [trecho('ponto', pt(W + 8, y), s1)];
  if (tipo === 'fim') {
    const b = naEtiqueta(12, e.h - 9);
    S.push(trecho('solta', s1, b, pt(8, y + 60), pt(4, b.y - 20)));
    S.push(trecho('ponto', b, naEtiqueta(e.w - 12, e.h - 9)));
  } else if (c) {
    const a = pt(c.x0, c.y);
    const b = pt(c.x1 - (tipo === 'nome' ? 0 : 42), c.y);
    S.push(trecho('solta', s1, a, pt(1, y + 4), pt(10, a.y - 30)), trecho('campo', a, b));
    if (tipo === 'nome') {
      const f = naEtiqueta(e.w - 4, e.h - 34);
      S.push(trecho('solta', b, f, pt(W - 6, b.y - 10), pt(W - 5, f.y + 40)), trecho('dentro', f, inicio));
    }
  } else {
    // Sem campo na tela: a agulha espera na margem.
    S.push(trecho('solta', s1, pt(12, y + 168), pt(1, y + 30), pt(8, y + 120)));
  }
  return S;
}

/** Etiqueta ao lado do formulário (computador, celular deitado). */
function tracarDeLado(m: Medidas, { tipo, campo: c, inicio }: Destino) {
  const { W, barra: y, etiqueta: e, naEtiqueta } = m;
  const dir = e.x + e.w;
  const s0 = pt(-8, y);
  if (tipo === 'fim') {
    const s1 = pt(dir + 26, y);
    const d = naEtiqueta(e.w - 18, e.h - 16);
    return [
      trecho('ponto', s0, s1),
      trecho('solta', s1, d, pt(dir + 62, y + 40), pt(dir + 44, d.y + 6)),
      trecho('ponto', d, naEtiqueta(18, e.h - 16)),
    ];
  }
  if (tipo === 'nome' && c) {
    // Pouco espaço dos lados (zoom, celular deitado): as curvas encolhem com ele.
    const fora = Math.min(1, (W - c.x1) / 80);
    const vao = Math.min(1, (c.x0 - dir) / 130);
    const s1 = pt(c.x1 + 34 * fora, y);
    const a = pt(c.x1, c.y);
    const b = pt(c.x0, c.y);
    const f = naEtiqueta(e.w - 5, e.h * 0.66);
    return [
      trecho('ponto', s0, s1),
      trecho('solta', s1, a, pt(c.x1 + 66 * fora, y + 70), pt(c.x1 + 40 * fora, a.y + 6)),
      trecho('campo', a, b),
      trecho('solta', b, f, pt(b.x - 60 * vao, b.y + 4), pt(f.x + 50 * vao, f.y + 70 * vao)),
      trecho('dentro', f, inicio),
    ];
  }
  const x = c ? c.x0 : Math.min(W - 40, dir + 120);
  const vao = Math.min(1, (x - dir) / 110);
  const s1 = pt(x - 44 * vao, y);
  const S = [trecho('ponto', s0, s1)];
  if (c) {
    const a = pt(c.x0, c.y);
    S.push(trecho('solta', s1, a, pt(x - 78 * vao, y + 110 * vao), pt(x - 52 * vao, c.y + 2)));
    S.push(trecho('campo', a, pt(c.x1 - 52, c.y)));
  }
  return S;
}

export const tracar = (m: Medidas, d: Destino) => (m.largo ? tracarDeLado(m, d) : tracarEmPe(m, d));

export const total = (S: Trecho[]) => S.reduce((n, s) => n + s.L, 0);

const mesmoLugar = (a: Pt, b: Pt) => (a.x | 0) === (b.x | 0) && (a.y | 0) === (b.y | 0);

/** Até onde dois caminhos são iguais: a linha volta só até ali, e não até o começo. */
export function comum(A: Trecho[], B: Trecho[]) {
  let n = 0;
  for (let i = 0; i < Math.min(A.length, B.length); i++) {
    const [s, t] = [A[i], B[i]];
    if (s.tipo === t.tipo && mesmoLugar(s.a, t.a) && mesmoLugar(s.b, t.b)) {
      n += s.L;
      continue;
    }
    if (s.tipo === 'ponto' && t.tipo === 'ponto' && dist(s.a, t.a) < 1) n += Math.min(s.L, t.L);
    break;
  }
  return n;
}

export interface Jeito {
  /** 0 a 1: linha frouxa (erro no campo). */
  folga: number;
  tensao: number;
  /** A última tecla: há quantos segundos, em que altura do campo (0 a 1) e com que força. */
  toque: { ha: number; c: number; f: number };
}

/** O ponto a `f` (0 a 1) do trecho, com a folga e a vibração do momento. */
export function em({ tipo, a, b, c1, c2 }: Trecho, f: number, { folga, tensao, toque }: Jeito): Pt {
  if (c1 && c2) {
    const g = 1 - f;
    const x = g * g * g * a.x + 3 * g * g * f * c1.x + 3 * g * f * f * c2.x + f * f * f * b.x;
    const y = g * g * g * a.y + 3 * g * g * f * c1.y + 3 * g * f * f * c2.y + f * f * f * b.y;
    const solto = Math.sin(Math.PI * f) * (1 - tensao * 0.8);
    return pt(x + solto * (Math.sin(f * 9 + a.y * 0.05) * 1.6 + folga * 4 * Math.sin(f * 14)), y);
  }
  const p = pt(entre(a.x, b.x, f), entre(a.y, b.y, f));
  if (tipo !== 'campo') return p;
  // Frouxa: a linha cede e sobra uma volta, como linha de carretel no pano.
  const u = Math.max(0, Math.min(1, (f - 0.5) / 0.24));
  const v = u * u * (3 - 2 * u) * Math.PI * 2;
  const lado = a.x < b.x ? 1 : -1;
  p.y += folga * (Math.sin(Math.PI * f) * 9 + Math.sin(f * Math.PI * 3) * 3 + 7.5 * (1 - Math.cos(v)));
  p.x += folga * (Math.sin(f * Math.PI * 2) * 6 + lado * 15 * Math.sin(v));
  if (toque.ha < 0.7) {
    const c = lado > 0 ? toque.c : 1 - toque.c;
    const corda = f < c ? f / c : (1 - f) / (1 - c);
    p.y += toque.f * corda * Math.exp(-6 * toque.ha) * Math.cos(toque.ha * 58);
  }
  return p;
}
