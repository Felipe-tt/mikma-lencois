import type { Ponto } from './detector';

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
export type TipoRetorno = 'ok' | 'erro' | 'aviso';

const COR: Record<TipoRetorno | 'base', string> = {
  base: '#ffffff',
  ok: '#22c55e',
  erro: '#ef4444',
  aviso: '#f59e0b',
};
/** Sem leitura nova por esse tempo, o código "sumiu" e a mira volta. */
const VALIDADE_MS = 420;
const RETORNO_MS = 1150;
const ETIQUETA_MS = 1900;
const LENDO_MAX_MS = 4000;

type Quad = [Ponto, Ponto, Ponto, Ponto];
interface Retorno {
  tipo: TipoRetorno;
  t0: number;
  texto: string;
}
/** Um código à vista (ou que acabou de sair), com o desenho e a resposta dele. */
interface Trilha {
  alvo: Quad; // em pixels do vídeo
  quad: Quad | null; // na tela, suavizado
  valido: boolean;
  nasceu: number;
  vistoEm: number;
  lendoDesde: number | null;
  ret: Retorno | null;
}
/** Depois de sumir por esse tempo, o código é esquecido (e a cor dele também). */
const ESQUECE_MS = 5000;

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const easeOut = (p: number) => 1 - (1 - p) ** 3;
function easeOutBack(p: number) {
  const c1 = 1.70158,
    c3 = c1 + 1;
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
  const x = parseInt(a.slice(1), 16),
    y = parseInt(b.slice(1), 16);
  const c = (s: number) => Math.round(lerp((x >> s) & 255, (y >> s) & 255, k));
  return `#${((1 << 24) | (c(16) << 16) | (c(8) << 8) | c(0)).toString(16).slice(1)}`;
}

/** Quadrilátero de cantos arredondados (o raio respeita lados curtos). */
function caminhoQuad(ctx: CanvasRenderingContext2D, q: Quad, raio: number) {
  const m = { x: (q[3].x + q[0].x) / 2, y: (q[3].y + q[0].y) / 2 };
  ctx.beginPath();
  ctx.moveTo(m.x, m.y);
  for (let i = 0; i < 4; i++) {
    const a = q[i],
      b = q[(i + 1) % 4];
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
  private trilhas = new Map<string, Trilha>();
  /** Os cantos da mira, quando não há código à vista. */
  private mquad: Quad | null = null;
  private trava = 0;
  /** Resposta sem código à vista (o código digitado): aparece na mira. */
  private solto: Retorno | null = null;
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
    private reduzido: boolean,
    limite: { dpr?: number; fps?: number } = {},
  ) {
    this.dprMax = limite.dpr ?? 2;
    // Folga de 4 ms: a 60 Hz, pedir 30 por segundo desenha um quadro sim, outro não.
    this.passoMs = limite.fps && limite.fps < 60 ? 1000 / limite.fps - 4 : 0;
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
  detectou(achados: Array<{ chave: string; cantos: Ponto[]; valido: boolean }>) {
    const agora = performance.now();
    let novo = false;
    for (const a of achados) {
      if (a.cantos.length !== 4) continue;
      const alvo = a.cantos.map(p => ({ ...p })) as Quad;
      const t = this.trilhas.get(a.chave);
      if (t) {
        if (agora - t.vistoEm > 500) {
          t.nasceu = agora;
          t.quad = null;
          novo ||= a.valido;
        }
        t.alvo = alvo;
        t.valido = a.valido;
        t.vistoEm = agora;
      } else {
        this.trilhas.set(a.chave, {
          alvo,
          quad: null,
          valido: a.valido,
          nasceu: agora,
          vistoEm: agora,
          lendoDesde: null,
          ret: null,
        });
        novo ||= a.valido;
      }
    }
    if (novo) navigator.vibrate?.(8);
  }

  /** O código foi mandado para conferir; o brilho corre até chegar a resposta. */
  lendo(chave?: string) {
    const t = chave ? this.trilhas.get(chave) : undefined;
    if (t) t.lendoDesde = performance.now();
    else this.soltoLendo = performance.now();
  }

  retorno(tipo: TipoRetorno, texto = '', chave?: string) {
    const ret = { tipo, t0: performance.now(), texto };
    const t = chave ? this.trilhas.get(chave) : undefined;
    if (t) {
      t.ret = ret;
      t.lendoDesde = null;
      t.vistoEm = Math.max(t.vistoEm, ret.t0 - VALIDADE_MS + 600);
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
  noVideo(x: number, y: number): Ponto | null {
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
    const lado = Math.min(this.w, this.h) * 0.56;
    const resp = this.reduzido ? 1 : 1 + Math.sin((t / 1000) * 2.2) * 0.015;
    const l = (lado * resp) / 2;
    const cx = this.w / 2,
      cy = this.h / 2;
    return [
      { x: cx - l, y: cy - l },
      { x: cx + l, y: cy - l },
      { x: cx + l, y: cy + l },
      { x: cx - l, y: cy + l },
    ];
  }

  private suavizar(de: Quad | null, para: Quad, k: number): Quad {
    return (de ?? para).map((p, i) => ({ x: lerp(p.x, para[i].x, k), y: lerp(p.y, para[i].y, k) })) as Quad;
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
    const vistas: Array<{ chave: string; tr: Trilha; quad: Quad }> = [];
    const k = this.reduzido ? 1 : 1 - Math.exp(-dt * 20);
    for (const [chave, tr] of this.trilhas) {
      if (t - tr.vistoEm > ESQUECE_MS) {
        this.trilhas.delete(chave);
        continue;
      }
      if (t - tr.vistoEm >= VALIDADE_MS) {
        tr.quad = null;
        continue;
      }
      const naTela = this.naTela(tr.alvo);
      if (!naTela) continue;
      const alvo = escalar(naTela, 1.14);
      // Recém-chegado: nasce um pouco maior e encolhe até o código.
      tr.quad = this.suavizar(tr.quad ?? (this.reduzido ? alvo : escalar(alvo, 1.25)), alvo, k);
      if (tr.lendoDesde && t - tr.lendoDesde > LENDO_MAX_MS) tr.lendoDesde = null;
      vistas.push({ chave, tr, quad: tr.quad });
    }
    // O mais perto da câmera (maior) por último: fica por cima.
    vistas.sort((a, b) => lado(a.quad) - lado(b.quad));

    const solto = this.solto && t - this.solto.t0 < ETIQUETA_MS ? this.solto : null;
    if (this.soltoLendo && t - this.soltoLendo > LENDO_MAX_MS) this.soltoLendo = null;
    const temCodigo = vistas.length > 0;
    this.trava = lerp(
      this.trava,
      temCodigo || (solto && t - solto.t0 < RETORNO_MS) ? 1 : 0,
      this.reduzido ? 1 : 1 - Math.exp(-dt * 10),
    );

    // A mira: some quando há código à vista; volta quando não há.
    const kM = this.reduzido ? 1 : 1 - Math.exp(-dt * 8);
    this.mquad = this.suavizar(this.mquad, this.mira(t), kM);

    // 1. Escurece em volta, com um "furo" em cada código (ou na mira).
    ctx.fillStyle = `rgba(0,0,0,${0.2 + 0.25 * this.trava})`;
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    if (temCodigo) {
      for (const v of vistas) {
        caminhoQuad(ctx, v.quad, clamp(lado(v.quad) * 0.12, 6, 22));
        ctx.fill();
      }
    } else {
      caminhoQuad(ctx, this.mquad, clamp(lado(this.mquad) * 0.12, 6, 22));
      ctx.fill();
    }
    ctx.restore();

    if (!temCodigo) this.desenharMira(t, solto);

    // A etiqueta de texto vai só na resposta mais nova (senão vira bagunça).
    let maisNova: { quad: Quad; ret: Retorno } | null = null;
    for (const v of vistas) {
      this.desenharCodigo(t, v.tr, v.quad);
      const r = v.tr.ret;
      if (r?.texto && t - r.t0 < ETIQUETA_MS && (!maisNova || r.t0 > maisNova.ret.t0)) {
        maisNova = { quad: v.quad, ret: r };
      }
    }
    if (maisNova) this.etiqueta(maisNova.quad, maisNova.ret.texto, COR[maisNova.ret.tipo], t - maisNova.ret.t0);
    else if (vistas.length === 1 && !vistas[0].tr.valido && !vistas[0].tr.ret) {
      this.etiqueta(vistas[0].quad, 'Não é etiqueta da loja', '#a3a3a3', 400);
    }
    // Várias à vista: um contador discreto em cima.
    const validas = vistas.filter(v => v.tr.valido).length;
    if (validas >= 2) this.contador(validas, vistas.filter(v => v.tr.ret?.tipo === 'ok').length);
    if (this.toque) this.anelFoco(t - this.toque.t0);
  };

  private anelFoco(idade: number) {
    const DURA = 900;
    if (!this.toque || idade > DURA) {
      this.toque = null;
      return;
    }
    const { ctx } = this;
    const p = this.reduzido ? 1 : easeOut(clamp(idade / 260, 0, 1));
    const a = clamp((DURA - idade) / 300, 0, 1);
    ctx.save();
    ctx.strokeStyle = rgba('#ffffff', 0.9 * a);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(this.toque.x, this.toque.y, lerp(46, 30, p), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** Mira no meio, com a linha que varre; a resposta do código digitado aparece nela. */
  private desenharMira(t: number, solto: Retorno | null) {
    const { ctx } = this;
    let quad = this.mquad!;
    const idadeRet = solto ? t - solto.t0 : Infinity;
    if (solto?.tipo === 'erro' && !this.reduzido && idadeRet < 450) {
      quad = escalar(quad, 1, Math.sin((idadeRet / 1000) * Math.PI * 2 * 9) * 7 * (1 - idadeRet / 450));
    }
    const forca = solto ? clamp(1 - Math.max(0, idadeRet - (RETORNO_MS - 300)) / 300, 0, 1) : 0;
    const cor = misturar(COR.base, solto ? COR[solto.tipo] : COR.base, forca);
    const raio = clamp(lado(quad) * 0.12, 6, 22);

    if (!this.reduzido && this.trava < 0.98) {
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
    this.cantos(quad, cor, raio, false);
    if (this.soltoLendo && !solto) this.brilho(quad, raio, t - this.soltoLendo);
    if (solto) {
      if (idadeRet < RETORNO_MS) this.icone(centro(quad), clamp(lado(quad) * 0.2, 20, 36), solto.tipo, idadeRet, forca);
      if (solto.texto) this.etiqueta(quad, solto.texto, COR[solto.tipo], idadeRet);
    }
  }

  /** Um código à vista: cantos, véu, brilho enquanto confere e a resposta (que fica enquanto ele está à vista). */
  private desenharCodigo(t: number, tr: Trilha, base: Quad) {
    const { ctx } = this;
    const ret = tr.ret;
    const idadeRet = ret ? t - ret.t0 : Infinity;
    let quad = base;
    if (ret?.tipo === 'erro' && !this.reduzido && idadeRet < 450) {
      quad = escalar(quad, 1, Math.sin((idadeRet / 1000) * Math.PI * 2 * 9) * 7 * (1 - idadeRet / 450));
    }
    const entra = ret ? (this.reduzido ? 1 : clamp(idadeRet / 200, 0, 1)) : 0;
    const invalido = !tr.valido && !ret;
    const cor = misturar(invalido ? '#d4d4d4' : COR.base, ret ? COR[ret.tipo] : COR.base, entra);
    const raio = clamp(lado(quad) * 0.12, 6, 22);

    // Véu de cor: forte logo depois da resposta, mais leve enquanto fica à vista.
    caminhoQuad(ctx, quad, raio);
    const veu = ret ? lerp(0.3, 0.16, clamp((idadeRet - RETORNO_MS + 300) / 300, 0, 1)) : 0.08;
    ctx.fillStyle = rgba(cor, veu * entra + (ret ? 0 : veu));
    ctx.fill();

    // Onda quando o código aparece.
    const idadeNasc = t - tr.nasceu;
    if (!this.reduzido && idadeNasc < 450) {
      const p = easeOut(idadeNasc / 450);
      caminhoQuad(ctx, escalar(quad, 1 + 0.22 * p), raio);
      ctx.strokeStyle = rgba(tr.valido ? '#ffffff' : '#d4d4d4', 0.7 * (1 - p));
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    this.cantos(quad, cor, raio, invalido);
    if (tr.lendoDesde && !ret) this.brilho(quad, raio, t - tr.lendoDesde);

    if (ret) {
      if (!this.reduzido && idadeRet < 810) {
        for (const atraso of [0, 160]) {
          const p = clamp((idadeRet - atraso) / 650, 0, 1);
          if (p <= 0 || p >= 1) continue;
          caminhoQuad(ctx, escalar(quad, 1 + 0.35 * easeOut(p)), raio);
          ctx.strokeStyle = rgba(COR[ret.tipo], 0.8 * (1 - p));
          ctx.lineWidth = 3 * (1 - p) + 1;
          ctx.stroke();
        }
      }
      // O ícone nasce grande e depois fica menor, enquanto o código estiver à vista.
      const encolhe = clamp((idadeRet - RETORNO_MS) / 300, 0, 1);
      const R = clamp(lado(quad) * lerp(0.2, 0.13, encolhe), 14, 36);
      this.icone(centro(quad), R, ret.tipo, idadeRet, 1);
    }
  }

  private brilho(quad: Quad, raio: number, idade: number) {
    if (this.reduzido) return;
    const { ctx } = this;
    caminhoQuad(ctx, quad, raio);
    const perim = lado(quad) * 4;
    ctx.save();
    ctx.setLineDash([perim * 0.18, perim * 0.82]);
    ctx.lineDashOffset = -(idade / 1000) * perim * 0.9;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,.95)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  /** "4 à vista · 3 ok", no canto de baixo à esquerda (o de cima tem o aviso, o da direita a luz). */
  private contador(vistas: number, ok: number) {
    const { ctx } = this;
    ctx.save();
    ctx.font = '600 14px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    const texto = `${vistas} à vista · ${ok} ok`;
    const larg = ctx.measureText(texto).width + 28,
      alt = 32;
    const x = 12,
      y = this.h - alt - 12;
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.beginPath();
    ctx.roundRect(x, y, larg, alt, alt / 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(texto, x + 14, y + alt / 2 + 0.5);
    ctx.restore();
  }

  private cantos(q: Quad, cor: string, raio: number, tracejado: boolean) {
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = cor;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (tracejado) ctx.setLineDash([6, 7]);
    for (let i = 0; i < 4; i++) {
      const p = q[i],
        ant = q[(i + 3) % 4],
        prox = q[(i + 1) % 4];
      const L = Math.min(30, dist(p, ant) * 0.28, dist(p, prox) * 0.28);
      const r = Math.min(raio, L * 0.8);
      const a = { x: p.x + ((ant.x - p.x) / dist(p, ant)) * L, y: p.y + ((ant.y - p.y) / dist(p, ant)) * L };
      const b = { x: p.x + ((prox.x - p.x) / dist(p, prox)) * L, y: p.y + ((prox.y - p.y) / dist(p, prox)) * L };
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
    ctx.fillStyle = COR[tipo];
    ctx.beginPath();
    ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(3, r * 0.16);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const prog = this.reduzido ? 1 : clamp((idade - 120) / 240, 0, 1);
    if (tipo === 'ok') {
      const pts = [
        { x: -0.42, y: 0.02 },
        { x: -0.12, y: 0.32 },
        { x: 0.45, y: -0.3 },
      ].map(p => ({ x: c.x + p.x * r, y: c.y + p.y * r }));
      const l1 = dist(pts[0], pts[1]),
        l2 = dist(pts[1], pts[2]);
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
    ctx.fillStyle = 'rgba(17,17,17,.86)';
    ctx.beginPath();
    ctx.roundRect(x, y, larg, alt, alt / 2);
    ctx.fill();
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
