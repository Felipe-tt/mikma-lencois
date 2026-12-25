import type { Point } from './detector';
import {
  type FeedbackKind,
  COLOR,
  VALID_MS,
  FEEDBACK_MS,
  LABEL_MS,
  READING_MAX_MS,
  type Quad,
  type Feedback,
  type Track,
  FORGET_MS,
  lerp,
  clamp,
  easeOut,
  center,
  side,
  scaleQuad,
  rgba,
  mix,
  quadPath,
  brilho,
  contador,
  cantos,
  icone,
  etiqueta,
} from './sceneDraw';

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
export class Scene {
  readonly ctx: CanvasRenderingContext2D;
  w = 0;
  h = 0;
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

  /** `limite`: densidade e quadros por segundo máximos do desenho (ver device.ts). */
  constructor(
    private canvas: HTMLCanvasElement,
    private video: HTMLVideoElement,
    readonly reducedMotion: boolean,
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
    if (newest) etiqueta(this, newest.quad, newest.ret.texto, COLOR[newest.ret.tipo], t - newest.ret.t0);
    else if (visible.length === 1 && !visible[0].tr.valido && !visible[0].tr.ret) {
      etiqueta(this, visible[0].quad, 'Não é etiqueta da loja', '#a3a3a3', 400);
    }
    // Várias à vista: um contador discreto em cima.
    const validCount = visible.filter(v => v.tr.valido).length;
    if (validCount >= 2) contador(this, validCount, visible.filter(v => v.tr.ret?.tipo === 'ok').length);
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
    cantos(this, quad, color, radius, false);
    if (this.soltoLendo && !released) brilho(this, quad, radius, t - this.soltoLendo);
    if (released) {
      if (feedbackAge < FEEDBACK_MS) {
        icone(this, center(quad), clamp(side(quad) * 0.2, 20, 36), released.tipo, feedbackAge, strength);
      }
      if (released.texto) etiqueta(this, quad, released.texto, COLOR[released.tipo], feedbackAge);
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
    let enter = 0;
    if (ret) enter = this.reducedMotion ? 1 : clamp(feedbackAge / 200, 0, 1);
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

    cantos(this, quad, color, radius, invalid);
    if (tr.lendoDesde && !ret) brilho(this, quad, radius, t - tr.lendoDesde);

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
      icone(this, center(quad), R, ret.tipo, feedbackAge, 1);
    }
  }
}
