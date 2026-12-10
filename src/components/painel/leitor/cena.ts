import type { Ponto } from './detector';

/**
 * Desenho por cima da câmera, num <canvas>, a 60 quadros por segundo:
 *
 * - sem código à vista, uma mira no meio com a linha que varre;
 * - achou um QR, os cantos da mira voam até os cantos do código e grudam
 *   nele (seguem a etiqueta se ela mexer), o resto da imagem escurece;
 * - enquanto a peça é conferida, um brilho corre pela borda do código;
 * - a resposta aparece em cima do próprio código: verde com ✓, vermelho
 *   com ✗ (e um tremido), amarelo com !, mais uma etiqueta com o texto.
 *
 * O detector manda os cantos em pixels do vídeo; aqui eles viram pixels da
 * tela, levando em conta o corte do object-cover.
 */
export type TipoRetorno = 'ok' | 'erro' | 'aviso';

const COR: Record<TipoRetorno | 'base', string> = {
  base: '#ffffff', ok: '#22c55e', erro: '#ef4444', aviso: '#f59e0b',
};
/** Sem leitura nova por esse tempo, o código "sumiu" e a mira volta. */
const VALIDADE_MS = 320;
const RETORNO_MS = 1150;
const ETIQUETA_MS = 1900;
const LENDO_MAX_MS = 4000;

type Quad = [Ponto, Ponto, Ponto, Ponto];
type Retorno = { tipo: TipoRetorno; t0: number; texto: string; quad: Quad };

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const easeOut = (p: number) => 1 - (1 - p) ** 3;
function easeOutBack(p: number) {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2;
}
function centro(q: Quad): Ponto {
  return { x: (q[0].x + q[1].x + q[2].x + q[3].x) / 4, y: (q[0].y + q[1].y + q[2].y + q[3].y) / 4 };
}
const dist = (a: Ponto, b: Ponto) => Math.hypot(a.x - b.x, a.y - b.y);
function lado(q: Quad) {
  return (dist(q[0], q[1]) + dist(q[1], q[2]) + dist(q[2], q[3]) + dist(q[3], q[0])) / 4;
}
function escalar(q: Quad, f: number, dx = 0): Quad {
  const c = centro(q);
  return q.map(p => ({ x: c.x + (p.x - c.x) * f + dx, y: c.y + (p.y - c.y) * f })) as Quad;
}
function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp(a, 0, 1)})`;
}
function misturar(a: string, b: string, k: number) {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  const c = (s: number) => Math.round(lerp((x >> s) & 255, (y >> s) & 255, k));
  return `#${((1 << 24) | (c(16) << 16) | (c(8) << 8) | c(0)).toString(16).slice(1)}`;
}

/** Quadrilátero de cantos arredondados (o raio respeita lados curtos). */
function caminhoQuad(ctx: CanvasRenderingContext2D, q: Quad, raio: number) {
  const m = { x: (q[3].x + q[0].x) / 2, y: (q[3].y + q[0].y) / 2 };
  ctx.beginPath();
  ctx.moveTo(m.x, m.y);
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    const r = Math.min(raio, dist(a, b) / 2, dist(a, q[(i + 3) % 4]) / 2);
    ctx.arcTo(a.x, a.y, b.x, b.y, r);
  }
  ctx.closePath();
}

export class Cena {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private quad: Quad | null = null;
  private alvo: Quad | null = null; // em pixels do vídeo
  private valido = true;
  private vistoEm = -1e9;
  private sumiuEm = -1e9;
  private travouEm = -1e9;
  private trava = 0;
  private lendoDesde: number | null = null;
  private ret: Retorno | null = null;
  private ultimo = 0;
  private raf = 0;
  private obs: ResizeObserver;

  constructor(private canvas: HTMLCanvasElement, private video: HTMLVideoElement, private reduzido: boolean) {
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

  /** Último resultado do detector (null: nada à vista). */
  detectou(cantos: Ponto[] | null, valido: boolean) {
    const agora = performance.now();
    if (!cantos || cantos.length !== 4) return;
    if (agora - this.vistoEm > 500 && agora - this.sumiuEm > 0) {
      this.travouEm = agora;
      if (valido) navigator.vibrate?.(8);
    }
    this.alvo = cantos.map(p => ({ ...p })) as Quad;
    this.valido = valido;
    this.vistoEm = agora;
  }

  /** O código foi mandado para conferir; o brilho corre até chegar a resposta. */
  lendo() {
    this.lendoDesde = performance.now();
  }

  retorno(tipo: TipoRetorno, texto = '') {
    const quad = this.quad ?? this.mira(performance.now());
    this.ret = { tipo, t0: performance.now(), texto, quad: quad.map(p => ({ ...p })) as Quad };
    this.lendoDesde = null;
  }

  private medir() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
  }

  /** Pixels do vídeo para pixels da tela (object-cover corta as sobras). */
  private naTela(q: Quad): Quad | null {
    const vw = this.video.videoWidth, vh = this.video.videoHeight;
    if (!vw || !vh || !this.w) return null;
    const s = Math.max(this.w / vw, this.h / vh);
    const ox = (this.w - vw * s) / 2, oy = (this.h - vh * s) / 2;
    return q.map(p => ({ x: p.x * s + ox, y: p.y * s + oy })) as Quad;
  }

  private mira(t: number): Quad {
    const lado = Math.min(this.w, this.h) * 0.56;
    const resp = this.reduzido ? 1 : 1 + Math.sin(t / 1000 * 2.2) * 0.015;
    const l = lado * resp / 2;
    const cx = this.w / 2, cy = this.h / 2;
    return [{ x: cx - l, y: cy - l }, { x: cx + l, y: cy - l }, { x: cx + l, y: cy + l }, { x: cx - l, y: cy + l }];
  }

  private quadro = (t: number) => {
    this.raf = requestAnimationFrame(this.quadro);
    const dt = Math.min(0.05, (t - (this.ultimo || t)) / 1000);
    this.ultimo = t;
    const { ctx, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    if (!this.w) return;

    const visto = this.alvo && t - this.vistoEm < VALIDADE_MS;
    if (!visto && this.vistoEm > this.sumiuEm && t - this.vistoEm >= VALIDADE_MS) this.sumiuEm = t;
    const ret = this.ret && t - this.ret.t0 < ETIQUETA_MS ? this.ret : null;
    if (this.lendoDesde && t - this.lendoDesde > LENDO_MAX_MS) this.lendoDesde = null;

    // Para onde os cantos vão: o código (com uma folga), a resposta parada
    // onde o código estava, ou a mira no meio.
    let alvo: Quad;
    const doCodigo = visto ? this.naTela(this.alvo!) : null;
    if (doCodigo) alvo = escalar(doCodigo, 1.14);
    else if (ret && t - ret.t0 < RETORNO_MS) alvo = ret.quad;
    else alvo = this.mira(t);

    const k = this.reduzido ? 1 : 1 - Math.exp(-dt * (doCodigo ? 20 : 8));
    this.quad = (this.quad ?? alvo).map((p, i) => ({ x: lerp(p.x, alvo[i].x, k), y: lerp(p.y, alvo[i].y, k) })) as Quad;
    this.trava = lerp(this.trava, doCodigo || (ret && t - ret.t0 < RETORNO_MS) ? 1 : 0, this.reduzido ? 1 : 1 - Math.exp(-dt * 10));

    let quad = this.quad;
    // Tremido de "não": só nos primeiros 450 ms da resposta vermelha.
    if (ret?.tipo === 'erro' && !this.reduzido) {
      const idade = t - ret.t0;
      if (idade < 450) quad = escalar(quad, 1, Math.sin(idade / 1000 * Math.PI * 2 * 9) * 7 * (1 - idade / 450));
    }

    const idadeRet = ret ? t - ret.t0 : Infinity;
    const forcaRet = ret ? clamp(1 - Math.max(0, idadeRet - (RETORNO_MS - 300)) / 300, 0, 1) : 0;
    const corRet = ret ? COR[ret.tipo] : COR.base;
    const invalido = !!doCodigo && !this.valido && !ret;
    const cor = misturar(invalido ? '#d4d4d4' : COR.base, corRet, ret ? forcaRet : 0);
    const raio = clamp(lado(quad) * 0.12, 6, 22);

    // 1. Escurece em volta, com um "furo" no código.
    ctx.fillStyle = `rgba(0,0,0,${0.2 + 0.25 * this.trava})`;
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    caminhoQuad(ctx, quad, raio);
    ctx.fill();
    ctx.restore();

    // 2. Véu de cor sobre o código.
    if (this.trava > 0.02) {
      caminhoQuad(ctx, quad, raio);
      ctx.fillStyle = rgba(cor, (ret ? 0.3 * forcaRet : 0.1) * this.trava);
      ctx.fill();
    }

    // 3. Linha que varre a mira (só sem código à vista).
    if (!this.reduzido && this.trava < 0.98) {
      const m = this.mira(t);
      const y = lerp(m[0].y + 10, m[3].y - 10, 0.5 + 0.5 * Math.sin(t / 1000 * 2.4));
      const g = ctx.createLinearGradient(m[0].x, 0, m[1].x, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, `rgba(255,255,255,${0.9 * (1 - this.trava)})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.save();
      ctx.shadowColor = 'rgba(255,255,255,.7)';
      ctx.shadowBlur = 12;
      ctx.strokeStyle = g;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(m[0].x + 12, y);
      ctx.lineTo(m[1].x - 12, y);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Onda quando trava no código.
    const idadeTrava = t - this.travouEm;
    if (!this.reduzido && idadeTrava < 450 && doCodigo) {
      const p = easeOut(idadeTrava / 450);
      caminhoQuad(ctx, escalar(quad, 1 + 0.22 * p), raio);
      ctx.strokeStyle = rgba(this.valido ? '#ffffff' : '#d4d4d4', 0.7 * (1 - p));
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 5. Os quatro cantos.
    this.cantos(quad, cor, raio, invalido);

    // 6. Brilho correndo pela borda enquanto confere.
    if (this.lendoDesde && !ret && !this.reduzido) {
      caminhoQuad(ctx, quad, raio);
      const perim = lado(quad) * 4;
      ctx.save();
      ctx.setLineDash([perim * 0.18, perim * 0.82]);
      ctx.lineDashOffset = -((t - this.lendoDesde) / 1000) * perim * 0.9;
      ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(255,255,255,.9)';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = 'rgba(255,255,255,.95)';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }

    // 7. Resposta: ondas, ícone e etiqueta.
    if (ret) {
      const c = centro(quad);
      if (idadeRet < RETORNO_MS) {
        if (!this.reduzido) {
          for (const atraso of [0, 160]) {
            const p = clamp((idadeRet - atraso) / 650, 0, 1);
            if (p <= 0 || p >= 1) continue;
            caminhoQuad(ctx, escalar(quad, 1 + 0.35 * easeOut(p)), raio);
            ctx.strokeStyle = rgba(corRet, 0.8 * (1 - p));
            ctx.lineWidth = 3 * (1 - p) + 1;
            ctx.stroke();
          }
        }
        this.icone(c, clamp(lado(quad) * 0.2, 20, 36), ret.tipo, idadeRet, forcaRet);
      }
      if (ret.texto) this.etiqueta(quad, ret.texto, corRet, idadeRet);
    } else if (invalido) {
      this.etiqueta(quad, 'Não é etiqueta da loja', '#a3a3a3', 400);
    }
  };

  private cantos(q: Quad, cor: string, raio: number, tracejado: boolean) {
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = cor;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = rgba(cor, 0.65);
    ctx.shadowBlur = 10;
    if (tracejado) ctx.setLineDash([6, 7]);
    for (let i = 0; i < 4; i++) {
      const p = q[i], ant = q[(i + 3) % 4], prox = q[(i + 1) % 4];
      const L = Math.min(30, dist(p, ant) * 0.28, dist(p, prox) * 0.28);
      const r = Math.min(raio, L * 0.8);
      const a = { x: p.x + (ant.x - p.x) / dist(p, ant) * L, y: p.y + (ant.y - p.y) / dist(p, ant) * L };
      const b = { x: p.x + (prox.x - p.x) / dist(p, prox) * L, y: p.y + (prox.y - p.y) / dist(p, prox) * L };
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.arcTo(p.x, p.y, b.x, b.y, r);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  private icone(c: Ponto, R: number, tipo: TipoRetorno, idade: number, forca: number) {
    const { ctx } = this;
    const pop = this.reduzido ? 1 : easeOutBack(clamp(idade / 280, 0, 1));
    const r = R * pop;
    if (r <= 0.5) return;
    ctx.save();
    ctx.globalAlpha = forca;
    ctx.shadowColor = 'rgba(0,0,0,.35)';
    ctx.shadowBlur = 16;
    ctx.fillStyle = COR[tipo];
    ctx.beginPath();
    ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(3, r * 0.16);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const prog = this.reduzido ? 1 : clamp((idade - 120) / 240, 0, 1);
    if (tipo === 'ok') {
      const pts = [{ x: -0.42, y: 0.02 }, { x: -0.12, y: 0.32 }, { x: 0.45, y: -0.3 }].map(p => ({ x: c.x + p.x * r, y: c.y + p.y * r }));
      const l1 = dist(pts[0], pts[1]), l2 = dist(pts[1], pts[2]);
      let resta = prog * (l1 + l2);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      const k1 = Math.min(1, resta / l1);
      ctx.lineTo(lerp(pts[0].x, pts[1].x, k1), lerp(pts[0].y, pts[1].y, k1));
      resta -= l1;
      if (resta > 0) {
        const k2 = Math.min(1, resta / l2);
        ctx.lineTo(lerp(pts[1].x, pts[2].x, k2), lerp(pts[1].y, pts[2].y, k2));
      }
      ctx.stroke();
    } else if (tipo === 'erro') {
      const d = r * 0.36;
      const p1 = clamp(prog * 2, 0, 1), p2 = clamp(prog * 2 - 1, 0, 1);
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
  private etiqueta(q: Quad, texto: string, cor: string, idade: number) {
    const { ctx } = this;
    const entrada = this.reduzido ? 1 : easeOut(clamp(idade / 260, 0, 1));
    const saida = clamp((ETIQUETA_MS - idade) / 300, 0, 1);
    const alpha = Math.min(entrada, saida);
    if (alpha <= 0) return;
    ctx.save();
    ctx.font = '600 15px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    const maxTexto = this.w - 32 - 40;
    let t = texto;
    if (ctx.measureText(t).width > maxTexto) {
      while (t.length > 1 && ctx.measureText(`${t}…`).width > maxTexto) t = t.slice(0, -1);
      t = `${t.trimEnd()}…`;
    }
    const larg = ctx.measureText(t).width + 40;
    const alt = 36;
    const ys = q.map(p => p.y);
    const c = centro(q);
    let y = Math.max(...ys) + 16;
    if (y + alt > this.h - 8) y = Math.min(...ys) - 16 - alt;
    y = clamp(y, 8, this.h - alt - 8) + (1 - entrada) * 8;
    const x = clamp(c.x - larg / 2, 12, this.w - larg - 12);
    ctx.globalAlpha = alpha;
    ctx.shadowColor = 'rgba(0,0,0,.3)';
    ctx.shadowBlur = 14;
    ctx.fillStyle = 'rgba(17,17,17,.86)';
    ctx.beginPath();
    ctx.roundRect(x, y, larg, alt, alt / 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = cor;
    ctx.beginPath();
    ctx.arc(x + 18, y + alt / 2, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(t, x + 30, y + alt / 2 + 0.5);
    ctx.restore();
  }
}
