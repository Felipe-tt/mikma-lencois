import type { Point } from './detector';

// Cores, contas e traços do desenho por cima da câmera (scene.ts).

export type FeedbackKind = 'ok' | 'erro' | 'aviso';

export const COLOR: Record<FeedbackKind | 'base', string> = {
  base: '#ffffff',
  ok: '#22c55e',
  erro: '#ef4444',
  aviso: '#f59e0b',
};
/** Sem leitura nova por esse tempo, o código "sumiu" e a mira volta. */
export const VALID_MS = 420;
export const FEEDBACK_MS = 1150;
export const LABEL_MS = 1900;
export const READING_MAX_MS = 4000;

export type Quad = [Point, Point, Point, Point];
export interface Feedback {
  tipo: FeedbackKind;
  t0: number;
  texto: string;
}
/** Um código à vista (ou que acabou de sair), com o desenho e a resposta dele. */
export interface Track {
  alvo: Quad; // em pixels do vídeo
  quad: Quad | null; // na tela, suavizado
  valido: boolean;
  nasceu: number;
  vistoEm: number;
  lendoDesde: number | null;
  ret: Feedback | null;
}
/** Depois de sumir por esse tempo, o código é esquecido (e a cor dele também). */
export const FORGET_MS = 5000;

export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const easeOut = (p: number) => 1 - (1 - p) ** 3;
function easeOutBack(p: number) {
  const c1 = 1.70158,
    c3 = c1 + 1;
  return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2;
}
export function center(q: Quad): Point {
  return { x: (q[0].x + q[1].x + q[2].x + q[3].x) / 4, y: (q[0].y + q[1].y + q[2].y + q[3].y) / 4 };
}
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export function side(q: Quad) {
  return (dist(q[0], q[1]) + dist(q[1], q[2]) + dist(q[2], q[3]) + dist(q[3], q[0])) / 4;
}
export function scaleQuad(q: Quad, f: number, dx = 0): Quad {
  const c = center(q);
  return q.map(p => ({ x: c.x + (p.x - c.x) * f + dx, y: c.y + (p.y - c.y) * f })) as Quad;
}
export function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp(a, 0, 1)})`;
}
export function mix(a: string, b: string, k: number) {
  const x = parseInt(a.slice(1), 16),
    y = parseInt(b.slice(1), 16);
  const c = (s: number) => Math.round(lerp((x >> s) & 255, (y >> s) & 255, k));
  return `#${((1 << 24) | (c(16) << 16) | (c(8) << 8) | c(0)).toString(16).slice(1)}`;
}

/** Quadrilátero de cantos arredondados (o raio respeita lados curtos). */
export function quadPath(ctx: CanvasRenderingContext2D, q: Quad, radius: number) {
  const m = { x: (q[3].x + q[0].x) / 2, y: (q[3].y + q[0].y) / 2 };
  ctx.beginPath();
  ctx.moveTo(m.x, m.y);
  for (let i = 0; i < 4; i++) {
    const a = q[i],
      b = q[(i + 1) % 4];
    const r = Math.min(radius, dist(a, b) / 2, dist(a, q[(i + 3) % 4]) / 2);
    ctx.arcTo(a.x, a.y, b.x, b.y, r);
  }
  ctx.closePath();
}

/** O que os traços precisam do Scene: onde desenhar e o tamanho da tela. */
export interface Paint {
  readonly ctx: CanvasRenderingContext2D;
  readonly w: number;
  readonly h: number;
  readonly reducedMotion: boolean;
}

export function brilho(s: Paint, quad: Quad, radius: number, age: number) {
  if (s.reducedMotion) return;
  const { ctx } = s;
  quadPath(ctx, quad, radius);
  const perimeter = side(quad) * 4;
  ctx.save();
  ctx.setLineDash([perimeter * 0.18, perimeter * 0.82]);
  ctx.lineDashOffset = -(age / 1000) * perimeter * 0.9;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,.95)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
}

/** "4 à vista · 3 ok", no canto de baixo à esquerda (o de cima tem o aviso, o da direita a luz). */
export function contador(s: Paint, visible: number, ok: number) {
  const { ctx } = s;
  ctx.save();
  ctx.font = '600 14px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const text = `${visible} à vista · ${ok} ok`;
  const width = ctx.measureText(text).width + 28,
    alt = 32;
  const x = 12,
    y = s.h - alt - 12;
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  ctx.beginPath();
  ctx.roundRect(x, y, width, alt, alt / 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 14, y + alt / 2 + 0.5);
  ctx.restore();
}

export function cantos(s: Paint, q: Quad, color: string, radius: number, dashed: boolean) {
  const { ctx } = s;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (dashed) ctx.setLineDash([6, 7]);
  for (let i = 0; i < 4; i++) {
    const p = q[i],
      ant = q[(i + 3) % 4],
      next = q[(i + 1) % 4];
    const L = Math.min(30, dist(p, ant) * 0.28, dist(p, next) * 0.28);
    const r = Math.min(radius, L * 0.8);
    const a = { x: p.x + ((ant.x - p.x) / dist(p, ant)) * L, y: p.y + ((ant.y - p.y) / dist(p, ant)) * L };
    const b = { x: p.x + ((next.x - p.x) / dist(p, next)) * L, y: p.y + ((next.y - p.y) / dist(p, next)) * L };
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.arcTo(p.x, p.y, b.x, b.y, r);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
}

export function icone(s: Paint, c: Point, R: number, kind: FeedbackKind, age: number, strength: number) {
  const { ctx } = s;
  const pop = s.reducedMotion ? 1 : easeOutBack(clamp(age / 280, 0, 1));
  const r = R * pop;
  if (r <= 0.5) return;
  ctx.save();
  ctx.globalAlpha = strength;
  ctx.fillStyle = COLOR[kind];
  ctx.beginPath();
  ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(3, r * 0.16);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const prog = s.reducedMotion ? 1 : clamp((age - 120) / 240, 0, 1);
  if (kind === 'ok') {
    const pts = [
      { x: -0.42, y: 0.02 },
      { x: -0.12, y: 0.32 },
      { x: 0.45, y: -0.3 },
    ].map(p => ({ x: c.x + p.x * r, y: c.y + p.y * r }));
    const l1 = dist(pts[0], pts[1]),
      l2 = dist(pts[1], pts[2]);
    let remaining = prog * (l1 + l2);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    const k1 = Math.min(1, remaining / l1);
    ctx.lineTo(lerp(pts[0].x, pts[1].x, k1), lerp(pts[0].y, pts[1].y, k1));
    remaining -= l1;
    if (remaining > 0) {
      const k2 = Math.min(1, remaining / l2);
      ctx.lineTo(lerp(pts[1].x, pts[2].x, k2), lerp(pts[1].y, pts[2].y, k2));
    }
    ctx.stroke();
  } else if (kind === 'erro') {
    const d = r * 0.36;
    const p1 = clamp(prog * 2, 0, 1),
      p2 = clamp(prog * 2 - 1, 0, 1);
    ctx.beginPath();
    ctx.moveTo(c.x - d, c.y - d);
    ctx.lineTo(c.x - d + 2 * d * p1, c.y - d + 2 * d * p1);
    if (p2 > 0) {
      ctx.moveTo(c.x + d, c.y - d);
      ctx.lineTo(c.x + d - 2 * d * p2, c.y - d + 2 * d * p2);
    }
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(c.x, c.y - r * 0.42);
    ctx.lineTo(c.x, c.y - r * 0.42 + r * 0.56 * prog);
    ctx.stroke();
    if (prog >= 1) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(c.x, c.y + r * 0.38, ctx.lineWidth * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Etiqueta com o texto da resposta, embaixo do código (ou em cima, se não couber). */
export function etiqueta(s: Paint, q: Quad, text: string, color: string, age: number) {
  const { ctx } = s;
  const enterK = s.reducedMotion ? 1 : easeOut(clamp(age / 260, 0, 1));
  const exitK = clamp((LABEL_MS - age) / 300, 0, 1);
  const alpha = Math.min(enterK, exitK);
  if (alpha <= 0) return;
  ctx.save();
  ctx.font = '600 15px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const maxTextWidth = s.w - 32 - 40;
  let t = text;
  if (ctx.measureText(t).width > maxTextWidth) {
    while (t.length > 1 && ctx.measureText(`${t}…`).width > maxTextWidth) t = t.slice(0, -1);
    t = `${t.trimEnd()}…`;
  }
  const width = ctx.measureText(t).width + 40;
  const alt = 36;
  const ys = q.map(p => p.y);
  const c = center(q);
  let y = Math.max(...ys) + 16;
  if (y + alt > s.h - 8) y = Math.min(...ys) - 16 - alt;
  y = clamp(y, 8, s.h - alt - 8) + (1 - enterK) * 8;
  const x = clamp(c.x - width / 2, 12, s.w - width - 12);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(17,17,17,.86)';
  ctx.beginPath();
  ctx.roundRect(x, y, width, alt, alt / 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x + 18, y + alt / 2, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(t, x + 30, y + alt / 2 + 0.5);
  ctx.restore();
}
