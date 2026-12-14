import { Agenda, type Caixa, type Janela, inteiroPara, paraVideo, pequeno } from './janelas';
import { criarRecorte, recorte2d, type Quadro, type Recorte } from './recorte';
import type { Achado, Ponto } from './detector';

/**
 * O leitor rápido, para o Chrome do Android (BarcodeDetector, que usa o ML
 * Kit do aparelho). Roda de preferência num worker (motor.worker.ts), longe
 * da tela; sem worker, roda na página mesmo.
 *
 * - vários leitores trabalham juntos: enquanto um lê, o outro já pega a
 *   próxima janela, e o mesmo quadro é lido em várias janelas (ver
 *   janelas.ts) antes do próximo chegar. Nenhuma janela é lida duas vezes
 *   no mesmo quadro: pula para a próxima em vez de esperar;
 * - quantos leitores em paralelo se acerta sozinho: começa com 2, prova 3 e
 *   fica com o que leu mais por segundo naquele aparelho;
 * - etiquetas grandes à vista: a passada da imagem inteira encolhe (lê
 *   igual, mais rápido); etiqueta pequena vista ganha uma janela só dela;
 * - celular mexendo rápido: o quadro sai borrado, então só a passada
 *   barata roda até ele parar;
 * - cada janela sai da GPU já recortada e no tamanho certo (recorte.ts);
 * - se o aparelho não dá conta do 4K, pede para a câmera baixar.
 */
type Nativo = {
  detect(src: ImageBitmapSource): Promise<Array<{ rawValue: string; cornerPoints?: Ponto[]; boundingBox?: DOMRectReadOnly }>>
};
export type NativoCtor = {
  new (opts: { formats: string[] }): Nativo
  getSupportedFormats?: () => Promise<string[]>
};

/** Leitores criados (o motor usa 2 ou 3, ver acima). */
const LEITORES = 3;
/** Etiqueta pequena sem ser vista por esse tempo deixa de ser seguida. */
const SEGUIR_MS = 1200;
/** Tamanho das etiquetas vistas nesse tempo define a passada `inteiro`. */
const TAMANHO_MS = 2500;
/** Passada mais lenta que isso, na média, com vídeo acima de Full HD: baixa a resolução. */
const LENTO_MS = 110;
/** Quanto tempo cada prova de leitores em paralelo dura. */
const PROVA_MS = 2500;

/** De onde vêm os quadros: o <video> da página ou os VideoFrames mandados ao worker. */
export interface Fonte {
  atual(): Quadro | null
  /** Resolve quando chega um quadro novo (ou quando a fonte para). */
  esperar(): Promise<void>
  /** Segura o quadro enquanto ele é lido; devolve quem solta. */
  segurar(q: Quadro): () => void
}

export type Estatistica = {
  passadas: number; porSegundo: number; mediaMs: number; leitores: number
  video: string; inteiro: number; movendo: boolean; janelas: Record<string, number>
};

function cantosDaCaixa(b: DOMRectReadOnly): Ponto[] {
  return [{ x: b.left, y: b.top }, { x: b.right, y: b.top }, { x: b.right, y: b.bottom }, { x: b.left, y: b.bottom }];
}

function caixa(c: Ponto[]): Caixa {
  const xs = c.map(p => p.x), ys = c.map(p => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export async function aquecer(Ctor: NativoCtor): Promise<Nativo[]> {
  const ds = Array.from({ length: LEITORES }, () => new Ctor({ formats: ['qr_code'] }));
  try {
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(64, 64) : Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
    const bmp = await createImageBitmap(c);
    await Promise.all(ds.map(d => d.detect(bmp).catch(() => [])));
    bmp.close();
  } catch { /* aquecer é só para ganhar tempo */ }
  return ds;
}

/** Quadros direto do <video>, contados pelo requestVideoFrameCallback. */
export function fonteVideo(video: HTMLVideoElement): Fonte & { parar(): void } {
  let n = 0;
  let parar = false;
  let acordar: Array<() => void> = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const rvfc = (video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback?.bind(video);
  const novo = () => {
    if (parar) return;
    n++;
    const a = acordar;
    acordar = [];
    for (const f of a) f();
    if (rvfc) rvfc(novo); else timer = setTimeout(novo, 33);
  };
  novo();
  return {
    atual: () => (video.readyState >= 2 && video.videoWidth ? { img: video, w: video.videoWidth, h: video.videoHeight, n } : null),
    esperar: () => new Promise<void>(r => { if (parar) r(); else acordar.push(r); }),
    segurar: () => () => undefined,
    parar() {
      parar = true;
      clearTimeout(timer);
      for (const f of acordar) f();
      acordar = [];
    },
  };
}

export function iniciarMotor(leitores: Nativo[], fonte: Fonte, aoAchar: (a: Achado[]) => void, opts: { baixar?: () => void; movendo?: () => boolean } = {}) {
  let parar = false;
  let recorte: Recorte = criarRecorte();
  let falhasRecorte = 0;
  const agenda = new Agenda();
  const seguidos = new Map<string, { caixa: Caixa; em: number }>();
  /** Lados (pixels do vídeo) das etiquetas vistas por último, para a passada `inteiro`. */
  const lados: Array<{ lado: number; em: number }> = [];
  let feitasQuadro = -1;
  let feitas = new Set<string>();

  const est: Estatistica = { passadas: 0, porSegundo: 0, mediaMs: 0, leitores: 2, video: '', inteiro: 0, movendo: false, janelas: {} };
  let janelaT0 = performance.now(), janelaN = 0;
  let pedidoBaixar = false;

  // Prova de leitores em paralelo: 2 por PROVA_MS, depois 3; fica com o melhor.
  let ativos = Math.min(2, leitores.length);
  let prova: { fase: 0 | 1 | 2; t0: number; n: number; taxa2: number } = { fase: 0, t0: 0, n: 0, taxa2: 0 };
  let acordarSlots: Array<() => void> = [];
  function mudarAtivos(n: number) {
    ativos = n;
    est.leitores = n;
    const a = acordarSlots;
    acordarSlots = [];
    for (const f of a) f();
  }
  function contarProva(agora: number) {
    if (prova.fase === 2 || leitores.length < 3) return;
    if (!prova.t0) { prova.t0 = agora; prova.n = 0; return; }
    prova.n++;
    if (agora - prova.t0 < PROVA_MS) return;
    const taxa = prova.n * 1000 / (agora - prova.t0);
    if (prova.fase === 0) { prova = { fase: 1, t0: agora, n: 0, taxa2: taxa }; mudarAtivos(3); }
    else { prova.fase = 2; if (taxa < prova.taxa2 * 1.12) mudarAtivos(2); }
  }

  function seguir(agora: number): Array<{ chave: string; caixa: Caixa }> {
    const out: Array<{ chave: string; caixa: Caixa }> = [];
    for (const [chave, s] of seguidos) {
      if (agora - s.em > SEGUIR_MS) seguidos.delete(chave);
      else out.push({ chave, caixa: s.caixa });
    }
    return out;
  }

  function menorLado(agora: number): number | null {
    while (lados.length && agora - lados[0].em > TAMANHO_MS) lados.shift();
    if (!lados.length) return null;
    let m = Infinity;
    for (const l of lados) m = Math.min(m, l.lado);
    return m;
  }

  /** A próxima janela ainda não lida neste quadro (ou null: todas já foram, espera o próximo). */
  function escolher(q: Quadro): Janela | null {
    if (feitasQuadro !== q.n) { feitasQuadro = q.n; feitas = new Set(); }
    const agora = performance.now();
    const movendo = opts.movendo?.() ?? false;
    const inteiroMax = inteiroPara(menorLado(agora), q.w, q.h);
    est.movendo = movendo;
    est.inteiro = inteiroMax;
    est.video = `${q.w}x${q.h}`;
    const seg = seguir(agora);
    for (let i = 0; i < 6; i++) {
      const j = agenda.proxima(q.w, q.h, seg, { movendo, inteiroMax });
      if (!feitas.has(j.id)) { feitas.add(j.id); return j; }
    }
    return null;
  }

  async function passada(d: Nativo, q: Quadro, j: Janela) {
    let bmp: ImageBitmap;
    const soltar = fonte.segurar(q);
    try {
      bmp = await recorte.tirar(q, j);
      falhasRecorte = 0;
    } catch {
      if (++falhasRecorte >= 3) { recorte.fechar(); recorte = recorte2d(); }
      return;
    } finally {
      soltar();
    }
    const t0 = performance.now();
    let r: Awaited<ReturnType<Nativo['detect']>> = [];
    try { r = await d.detect(bmp); } catch { /* quadro ruim */ } finally { bmp.close(); }
    const agora = performance.now();
    const ms = agora - t0;
    if (parar) return;

    est.passadas++;
    est.mediaMs = est.mediaMs ? est.mediaMs * 0.9 + ms * 0.1 : ms;
    janelaN++;
    if (agora - janelaT0 > 1000) { est.porSegundo = janelaN * 1000 / (agora - janelaT0); janelaT0 = agora; janelaN = 0; }
    contarProva(agora);
    if (!pedidoBaixar && opts.baixar && est.passadas > 40 && est.mediaMs > LENTO_MS && Math.max(q.w, q.h) > 1920) {
      pedidoBaixar = true;
      opts.baixar();
    }

    const achados: Achado[] = [];
    for (const x of r) {
      const c = x.cornerPoints?.length === 4 ? x.cornerPoints : x.boundingBox ? cantosDaCaixa(x.boundingBox) : null;
      if (!c || !x.rawValue) continue;
      const cantos = c.map(p => paraVideo(j, p));
      achados.push({ texto: x.rawValue, cantos });
      const cx = caixa(cantos);
      const lado = Math.max(cx.w, cx.h);
      lados.push({ lado, em: agora });
      if (lados.length > 64) lados.shift();
      if (pequeno(lado, q.w, q.h)) seguidos.set(x.rawValue, { caixa: cx, em: agora });
      else seguidos.delete(x.rawValue);
    }
    if (achados.length) {
      const nome = j.id.startsWith('seguir:') ? 'seguir' : j.id.replace(/\d$/, '');
      est.janelas[nome] = (est.janelas[nome] ?? 0) + achados.length;
    }
    aoAchar(achados);
  }

  async function trabalhar(d: Nativo, i: number) {
    while (!parar) {
      if (i >= ativos) { await new Promise<void>(r => acordarSlots.push(r)); continue; }
      const q = fonte.atual();
      const j = q && escolher(q);
      if (!q || !j) { await fonte.esperar(); continue; }
      await passada(d, q, j);
    }
  }
  leitores.forEach((d, i) => void trabalhar(d, i));

  return {
    estatistica: () => est,
    parar() {
      parar = true;
      mudarAtivos(0);
      recorte.fechar();
    },
  };
}
