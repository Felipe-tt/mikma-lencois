import type { Point } from './detector';

/**
 * Desenho por cima da câmera, num <canvas>, a 60 quadros por segundo:
 *
 * - sem código à vista, uma mira no meio com a linha que varre;
 * - cada QR à vista ganha os próprios cantos, grudados nele (seguem a
 *   etiqueta se ela mexer); o resto da imagem escurece;
 * - enquanto a peça é conferida, um brilho corre pela borda do código;
 * - a resposta fica em cima do próprio código enquanto ele está à vista:
 *   verde com ✓, vermelho com ✗ (e um tremido), amarelo com !. Com várias
 *   etiquetas na frente, dá para ver de relance quais já contaram. A
 *   resposta mais nova ganha também uma etiqueta com o texto.
 *
 * O detector manda os cantos em pixels do vídeo; aqui eles viram pixels da
 * tela, levando em conta o corte do object-cover.
 */
export type FeedbackKind = 'ok' | 'erro' | 'aviso';

const COLOR: Record<FeedbackKind | 'base', string> = {
  base: '#ffffff',
  ok: '#22c55e',
  erro: '#ef4444',
  aviso: '#f59e0b',
};
/** Sem leitura nova por esse tempo, o código "sumiu" e a mira volta. */
const VALID_MS = 420;
const FEEDBACK_MS = 1150;
const LABEL_MS = 1900;
const READING_MAX_MS = 4000;

type Quad = [Point, Point, Point, Point];
interface Feedback {
  tipo: FeedbackKind;
  t0: number;
  texto: string;
}
/** Um código à vista (ou que acabou de sair), com o desenho e a resposta dele. */
interface Track {
  alvo: Quad; // em pixels do vídeo
  quad: Quad | null; // na tela, suavizado
  valido: boolean;
  nasceu: number;
  vistoEm: number;
  lendoDesde: number | null;
  ret: Feedback | null;
}
/** Depois de sumir por esse tempo, o código é esquecido (e a cor dele também). */
const FORGET_MS = 5000;

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const easeOut = (p: number) => 1 - (1 - p) ** 3;
function easeOutBack(p: number) {
  const c1 = 1.70158,
    c3 = c1 + 1;
  return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2;
}
function center(q: Quad): Point {
  return { x: (q[0].x + q[1].x + q[2].x + q[3].x) / 4, y: (q[0].y + q[1].y + q[2].y + q[3].y) / 4 };
}
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
function side(q: Quad) {
  return (dist(q[0], q[1]) + dist(q[1], q[2]) + dist(q[2], q[3]) + dist(q[3], q[0])) / 4;
}
function scaleQuad(q: Quad, f: number, dx = 0): Quad {
  const c = center(q);
  return q.map(p => ({ x: c.x + (p.x - c.x) * f + dx, y: c.y + (p.y - c.y) * f })) as Quad;
}
function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp(a, 0, 1)})`;
}
function mix(a: string, b: string, k: number) {
  const x = parseInt(a.slice(1), 16),
    y = parseInt(b.slice(1), 16);
  const c = (s: number) => Math.round(lerp((x >> s) & 255, (y >> s) & 255, k));
  return `#${((1 << 24) | (c(16) << 16) | (c(8) << 8) | c(0)).toString(16).slice(1)}`;
}

/** Quadrilátero de cantos arredondados (o raio respeita lados curtos). */
function quadPath(ctx: CanvasRenderingContext2D, q: Quad, radius: number) {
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

export class Scene {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private trilhas = new Map<string, Track>();
  /** Os cantos da mira, quando não há código à vista. */
  private mquad: Quad | null = null;
  private trava = 0;
  /** Resposta sem código à vista (o código digitado): aparece na mira. */
  private solto: Feedback | null = null;
  private soltoLendo: number | null = null;
  private ultimo = 0;
  /** Toque para focar: um anel que encolhe no ponto tocado (pixels da tela). */
  private toque: { x: number; y: number; t0: number } | null = null;
  private raf = 0;
  private obs: ResizeObserver;
  /** Quadros por segundo da tela (só para o modo debug). */
  fps = 0;
  private fpsT0 = 0;
  private fpsN = 0;

  private dprMax: number;
  /** Intervalo mínimo entre dois desenhos (celular fraco desenha a 30 por segundo). */
  private passoMs: number;

  /** `limite`: densidade e quadros por segundo máximos do desenho (ver aparelho.ts). */
  constructor(
    private canvas: HTMLCanvasElement,
    private video: HTMLVideoElement,
    private reducedMotion: boolean,
    limits: { dpr?: number; fps?: number } = {},
  ) {
    this.dprMax = limits.dpr ?? 2;
    // Folga de 4 ms: a 60 Hz, pedir 30 por segundo desenha um quadro sim, outro não.
    this.passoMs = limits.fps && limits.fps < 60 ? 1000 / limits.fps - 4 : 0;
    this.ctx = canvas.getContext('2d')!;
    this.obs = new ResizeObserver(() => this.medir());
    this.obs.observe(canvas);
    this.medir();
    this.raf = requestAnimationFrame(this.quadro);
  }

  destruir() {
    cancelAnimationFrame(this.raf);
    this.obs.disconnect();
  }

  /** Tudo o que o detector achou neste quadro. `chave` identifica a etiqueta entre um quadro e outro. */
  detectou(found: Array<{ chave: string; cantos: Point[]; valido: boolean }>) {
    const now = performance.now();
    let isNew = false;
    for (const a of found) {
      if (a.cantos.length !== 4) continue;
      const target = a.cantos.map(p => ({ ...p })) as Quad;
      const t = this.trilhas.get(a.chave);
      if (t) {
        if (now - t.vistoEm > 500) {
          t.nasceu = now;
          t.quad = null;
          isNew ||= a.valido;
        }
        t.alvo = target;
        t.valido = a.valido;
        t.vistoEm = now;
      } else {
        this.trilhas.set(a.chave, {
          alvo: target,
          quad: null,
          valido: a.valido,
          nasceu: now,
          vistoEm: now,
          lendoDesde: null,
          ret: null,
        });
        isNew ||= a.valido;
      }
    }
    if (isNew) navigator.vibrate?.(8);
  }

  /** O código foi mandado para conferir; o brilho corre até chegar a resposta. */
  lendo(key?: string) {
    const t = key ? this.trilhas.get(key) : undefined;
    if (t) t.lendoDesde = performance.now();
    else this.soltoLendo = performance.now();
  }

  retorno(kind: FeedbackKind, text = '', key?: string) {
    const ret = { tipo: kind, t0: performance.now(), texto: text };
    const t = key ? this.trilhas.get(key) : undefined;
    if (t) {
      t.ret = ret;
      t.lendoDesde = null;
      t.vistoEm = Math.max(t.vistoEm, ret.t0 - VALID_MS + 600);
    } else {
      this.solto = ret;
      this.soltoLendo = null;
    }
  }

  /** Mostra onde a câmera vai focar (x, y em pixels do canvas, como no toque). */
  foco(x: number, y: number) {
    this.toque = { x, y, t0: performance.now() };
  }

  /** Ponto da tela para fração do vídeo (0 a 1), desfazendo o corte do object-cover. */
  noVideo(x: number, y: number): Point | null {
    const vw = this.video.videoWidth,
      vh = this.video.videoHeight;
    if (!vw || !vh || !this.w) return null;
    const s = Math.max(this.w / vw, this.h / vh);
    const ox = (this.w - vw * s) / 2,
      oy = (this.h - vh * s) / 2;
    return { x: clamp((x - ox) / s / vw, 0, 1), y: clamp((y - oy) / s / vh, 0, 1) };
  }

  private medir() {
    const r = this.canvas.getBoundingClientRect();
    // Sem sombras e no máximo 2x (1,5x no celular fraco): o desenho por cima
    // da câmera fica barato e a GPU sobra para o vídeo e para o leitor.
    this.dpr = Math.min(window.devicePixelRatio || 1, this.dprMax);
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
  }

  /** Pixels do vídeo para pixels da tela (object-cover corta as sobras). */
  private naTela(q: Quad): Quad | null {
    const vw = this.video.videoWidth,
      vh = this.video.videoHeight;
    if (!vw || !vh || !this.w) return null;
    const s = Math.max(this.w / vw, this.h / vh);
    const ox = (this.w - vw * s) / 2,
      oy = (this.h - vh * s) / 2;
    return q.map(p => ({ x: p.x * s + ox, y: p.y * s + oy })) as Quad;
  }

  private mira(t: number): Quad {
    const aimSide = Math.min(this.w, this.h) * 0.56;
    const resp = this.reducedMotion ? 1 : 1 + Math.sin((t / 1000) * 2.2) * 0.015;
    const l = (aimSide * resp) / 2;
    const cx = this.w / 2,
      cy = this.h / 2;
    return [
      { x: cx - l, y: cy - l },
      { x: cx + l, y: cy - l },
      { x: cx + l, y: cy + l },
      { x: cx - l, y: cy + l },
    ];
  }

  private suavizar(from: Quad | null, to: Quad, k: number): Quad {
    return (from ?? to).map((p, i) => ({ x: lerp(p.x, to[i].x, k), y: lerp(p.y, to[i].y, k) })) as Quad;
  }

  private quadro = (t: number) => {
    this.raf = requestAnimationFrame(this.quadro);
    if (this.passoMs && this.ultimo && t - this.ultimo < this.passoMs) return;
    this.fpsN++;
    if (t - this.fpsT0 >= 1000) {
      this.fps = (this.fpsN * 1000) / (t - this.fpsT0 || 1);
      this.fpsT0 = t;
      this.fpsN = 0;
    }
    const dt = Math.min(0.05, (t - (this.ultimo || t)) / 1000);
    this.ultimo = t;
    const { ctx, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    if (!this.w) return;

    // Quem está à vista agora (com os cantos já na tela).
    const visible: Array<{ chave: string; tr: Track; quad: Quad }> = [];
    const k = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 20);
    for (const [key, tr] of this.trilhas) {
      if (t - tr.vistoEm > FORGET_MS) {
        this.trilhas.delete(key);
        continue;
      }
      if (t - tr.vistoEm >= VALID_MS) {
        tr.quad = null;
        continue;
      }
      const onScreen = this.naTela(tr.alvo);
      if (!onScreen) continue;
      const target = scaleQuad(onScreen, 1.14);
      // Recém-chegado: nasce um pouco maior e encolhe até o código.
      tr.quad = this.suavizar(tr.quad ?? (this.reducedMotion ? target : scaleQuad(target, 1.25)), target, k);
      if (tr.lendoDesde && t - tr.lendoDesde > READING_MAX_MS) tr.lendoDesde = null;
      visible.push({ chave: key, tr, quad: tr.quad });
    }
    // O mais perto da câmera (maior) por último: fica por cima.
    visible.sort((a, b) => side(a.quad) - side(b.quad));

    const released = this.solto && t - this.solto.t0 < LABEL_MS ? this.solto : null;
    if (this.soltoLendo && t - this.soltoLendo > READING_MAX_MS) this.soltoLendo = null;
    const hasCode = visible.length > 0;
    this.trava = lerp(
      this.trava,
      hasCode || (released && t - released.t0 < FEEDBACK_MS) ? 1 : 0,
      this.reducedMotion ? 1 : 1 - Math.exp(-dt * 10),
    );

    // A mira: some quando há código à vista; volta quando não há.
    const kM = this.reducedMotion ? 1 : 1 - Math.exp(-dt * 8);
    this.mquad = this.suavizar(this.mquad, this.mira(t), kM);

    // 1. Escurece em volta, com um "furo" em cada código (ou na mira).
    ctx.fillStyle = `rgba(0,0,0,${0.2 + 0.25 * this.trava})`;
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    if (hasCode) {
      for (const v of visible) {
        quadPath(ctx, v.quad, clamp(side(v.quad) * 0.12, 6, 22));
        ctx.fill();
      }
    } else {
      quadPath(ctx, this.mquad, clamp(side(this.mquad) * 0.12, 6, 22));
      ctx.fill();
    }
    ctx.restore();

    if (!hasCode) this.desenharMira(t, released);

    // A etiqueta de texto vai só na resposta mais nova (senão vira bagunça).
    let newest: { quad: Quad; ret: Feedback } | null = null;
    for (const v of visible) {
      this.desenharCodigo(t, v.tr, v.quad);
      const r = v.tr.ret;
      if (r?.texto && t - r.t0 < LABEL_MS && (!newest || r.t0 > newest.ret.t0)) {
        newest = { quad: v.quad, ret: r };
      }
    }
    if (newest) this.etiqueta(newest.quad, newest.ret.texto, COLOR[newest.ret.tipo], t - newest.ret.t0);
    else if (visible.length === 1 && !visible[0].tr.valido && !visible[0].tr.ret) {
      this.etiqueta(visible[0].quad, 'Não é etiqueta da loja', '#a3a3a3', 400);
    }
    // Várias à vista: um contador discreto em cima.
    const validCount = visible.filter(v => v.tr.valido).length;
    if (validCount >= 2) this.contador(validCount, visible.filter(v => v.tr.ret?.tipo === 'ok').length);
    if (this.toque) this.anelFoco(t - this.toque.t0);
  };

  private anelFoco(age: number) {
    const DURATION = 900;
    if (!this.toque || age > DURATION) {
      this.toque = null;
      return;
    }
    const { ctx } = this;
    const p = this.reducedMotion ? 1 : easeOut(clamp(age / 260, 0, 1));
    const a = clamp((DURATION - age) / 300, 0, 1);
    ctx.save();
    ctx.strokeStyle = rgba('#ffffff', 0.9 * a);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(this.toque.x, this.toque.y, lerp(46, 30, p), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** Mira no meio, com a linha que varre; a resposta do código digitado aparece nela. */
  private desenharMira(t: number, released: Feedback | null) {
    const { ctx } = this;
    let quad = this.mquad!;
    const feedbackAge = released ? t - released.t0 : Infinity;
    if (released?.tipo === 'erro' && !this.reducedMotion && feedbackAge < 450) {
      quad = scaleQuad(quad, 1, Math.sin((feedbackAge / 1000) * Math.PI * 2 * 9) * 7 * (1 - feedbackAge / 450));
    }
    const strength = released ? clamp(1 - Math.max(0, feedbackAge - (FEEDBACK_MS - 300)) / 300, 0, 1) : 0;
    const color = mix(COLOR.base, released ? COLOR[released.tipo] : COLOR.base, strength);
    const radius = clamp(side(quad) * 0.12, 6, 22);

    if (!this.reducedMotion && this.trava < 0.98) {
      const y = lerp(quad[0].y + 10, quad[3].y - 10, 0.5 + 0.5 * Math.sin((t / 1000) * 2.4));
      const g = ctx.createLinearGradient(quad[0].x, 0, quad[1].x, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, `rgba(255,255,255,${0.9 * (1 - this.trava)})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.save();
      ctx.strokeStyle = g;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(quad[0].x + 12, y);
      ctx.lineTo(quad[1].x - 12, y);
      ctx.stroke();
      ctx.restore();
    }
    this.cantos(quad, color, radius, false);
    if (this.soltoLendo && !released) this.brilho(quad, radius, t - this.soltoLendo);
    if (released) {
      if (feedbackAge < FEEDBACK_MS) {
        this.icone(center(quad), clamp(side(quad) * 0.2, 20, 36), released.tipo, feedbackAge, strength);
      }
      if (released.texto) this.etiqueta(quad, released.texto, COLOR[released.tipo], feedbackAge);
    }
  }

  /** Um código à vista: cantos, véu, brilho enquanto confere e a resposta (que fica enquanto ele está à vista). */
  private desenharCodigo(t: number, tr: Track, base: Quad) {
    const { ctx } = this;
    const ret = tr.ret;
    const feedbackAge = ret ? t - ret.t0 : Infinity;
    let quad = base;
    if (ret?.tipo === 'erro' && !this.reducedMotion && feedbackAge < 450) {
      quad = scaleQuad(quad, 1, Math.sin((feedbackAge / 1000) * Math.PI * 2 * 9) * 7 * (1 - feedbackAge / 450));
    }
    const enter = ret ? (this.reducedMotion ? 1 : clamp(feedbackAge / 200, 0, 1)) : 0;
    const invalid = !tr.valido && !ret;
    const color = mix(invalid ? '#d4d4d4' : COLOR.base, ret ? COLOR[ret.tipo] : COLOR.base, enter);
    const radius = clamp(side(quad) * 0.12, 6, 22);

    // Véu de cor: forte logo depois da resposta, mais leve enquanto fica à vista.
    quadPath(ctx, quad, radius);
    const veil = ret ? lerp(0.3, 0.16, clamp((feedbackAge - FEEDBACK_MS + 300) / 300, 0, 1)) : 0.08;
    ctx.fillStyle = rgba(color, veil * enter + (ret ? 0 : veil));
    ctx.fill();

    // Onda quando o código aparece.
    const bornAge = t - tr.nasceu;
    if (!this.reducedMotion && bornAge < 450) {
      const p = easeOut(bornAge / 450);
      quadPath(ctx, scaleQuad(quad, 1 + 0.22 * p), radius);
      ctx.strokeStyle = rgba(tr.valido ? '#ffffff' : '#d4d4d4', 0.7 * (1 - p));
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    this.cantos(quad, color, radius, invalid);
    if (tr.lendoDesde && !ret) this.brilho(quad, radius, t - tr.lendoDesde);

    if (ret) {
      if (!this.reducedMotion && feedbackAge < 810) {
        for (const delay of [0, 160]) {
          const p = clamp((feedbackAge - delay) / 650, 0, 1);
          if (p <= 0 || p >= 1) continue;
          quadPath(ctx, scaleQuad(quad, 1 + 0.35 * easeOut(p)), radius);
          ctx.strokeStyle = rgba(COLOR[ret.tipo], 0.8 * (1 - p));
          ctx.lineWidth = 3 * (1 - p) + 1;
          ctx.stroke();
        }
      }
      // O ícone nasce grande e depois fica menor, enquanto o código estiver à vista.
      const shrink = clamp((feedbackAge - FEEDBACK_MS) / 300, 0, 1);
      const R = clamp(side(quad) * lerp(0.2, 0.13, shrink), 14, 36);
      this.icone(center(quad), R, ret.tipo, feedbackAge, 1);
    }
  }

  private brilho(quad: Quad, radius: number, age: number) {
    if (this.reducedMotion) return;
    const { ctx } = this;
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
  private contador(visible: number, ok: number) {
    const { ctx } = this;
    ctx.save();
    ctx.font = '600 14px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    const text = `${visible} à vista · ${ok} ok`;
    const width = ctx.measureText(text).width + 28,
      alt = 32;
    const x = 12,
      y = this.h - alt - 12;
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.beginPath();
    ctx.roundRect(x, y, width, alt, alt / 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 14, y + alt / 2 + 0.5);
    ctx.restore();
  }

  private cantos(q: Quad, color: string, radius: number, dashed: boolean) {
    const { ctx } = this;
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

  private icone(c: Point, R: number, kind: FeedbackKind, age: number, strength: number) {
    const { ctx } = this;
    const pop = this.reducedMotion ? 1 : easeOutBack(clamp(age / 280, 0, 1));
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
    const prog = this.reducedMotion ? 1 : clamp((age - 120) / 240, 0, 1);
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
  private etiqueta(q: Quad, text: string, color: string, age: number) {
    const { ctx } = this;
    const enterK = this.reducedMotion ? 1 : easeOut(clamp(age / 260, 0, 1));
    const exitK = clamp((LABEL_MS - age) / 300, 0, 1);
    const alpha = Math.min(enterK, exitK);
    if (alpha <= 0) return;
    ctx.save();
    ctx.font = '600 15px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    const maxTextWidth = this.w - 32 - 40;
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
    if (y + alt > this.h - 8) y = Math.min(...ys) - 16 - alt;
    y = clamp(y, 8, this.h - alt - 8) + (1 - enterK) * 8;
    const x = clamp(c.x - width / 2, 12, this.w - width - 12);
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
}
