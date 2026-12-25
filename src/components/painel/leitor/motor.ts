import { stepBelow, sleep, Budget, profileFor, type DeviceProfile } from './aparelho';
import { spotsFromMap, sharpness } from './atencao';
import type { Detection, Point } from './detector';
import { Schedule, type Box, type ScanWindow, fullFor, toVideo, isSmall } from './janelas';
import { createCropper, recorte2d, type Frame, type Cropper } from './recorte';

/**
 * O leitor rápido, para o Chrome do Android (BarcodeDetector, que usa o ML
 * Kit do aparelho). Roda de preferência num worker (motor.worker.ts), longe
 * da tela; sem worker, roda na página mesmo.
 *
 * - vários leitores trabalham juntos: enquanto um lê, o outro já pega a
 *   próxima janela, e o mesmo quadro é lido em várias janelas (ver
 *   janelas.ts) antes do próximo chegar. Nenhuma janela é lida duas vezes
 *   no mesmo quadro: pula para a próxima em vez de esperar;
 * - quantos leitores em paralelo se acerta sozinho: começa com 1, prova 2 e
 *   só fica com 2 se ler bem mais por segundo naquele aparelho;
 * - etiquetas grandes à vista: a passada da imagem inteira encolhe (lê
 *   igual, mais rápido); etiqueta pequena vista ganha uma janela só dela;
 * - celular mexendo rápido: o quadro sai borrado, então só a passada
 *   barata roda até ele parar;
 * - cada janela sai da GPU já recortada e no tamanho certo (recorte.ts);
 * - a GPU também faz, oito vezes por segundo, um mapa de onde há cara de
 *   QR (atencao.ts): cada lugar ganha uma janela ampliada só dele, no lugar
 *   da busca às cegas pelos cantos. Se um lugar desses não lê, a câmera
 *   foca nele sozinha e, se nem assim ler, pede o zoom da câmera por uns
 *   segundos. O mesmo mapa diz quando o quadro borrou;
 * - o ritmo segue o aparelho (aparelho.ts): no máximo tantas passadas por
 *   segundo e uma parte do tempo, e a passada lenta espaça a próxima. Assim
 *   sobra núcleo e GPU para a câmera e a tela no celular fraco;
 * - se as passadas continuam lentas, pede para a câmera descer um degrau
 *   de resolução (e de novo, se for preciso).
 */
interface NativeDetector {
  detect(
    src: ImageBitmapSource,
  ): Promise<Array<{ rawValue: string; cornerPoints?: Point[]; boundingBox?: DOMRectReadOnly }>>;
}
export interface NativeCtor {
  new (opts: { formats: string[] }): NativeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

/** Leitores criados (o motor usa 2 ou 3, ver acima). */
const DETECTORS = 2;
/** Etiqueta pequena sem ser vista por esse tempo deixa de ser seguida. */
const FOLLOW_MS = 1200;
/** Tamanho das etiquetas vistas nesse tempo define a passada `inteiro`. */
const SIZE_MS = 2500;
/** Passada mais lenta que isso, na média: a câmera desce um degrau de resolução. */
const SLOW_MS = 110;
/** Quanto tempo cada prova de leitores em paralelo dura. */
const TRIAL_MS = 2500;
/** Um foco que fica esse tempo sem ser lido pede para a câmera focar nele. */
const STUBBORN_FOCUS_MS = 700;
/** Intervalo mínimo entre dois pedidos de foco. */
const REFOCUS_MS = 2500;
/** Depois de focar, quanto mais o foco teimoso espera antes de pedir o zoom da câmera. */
const ZOOM_AFTER_MS = 1000;
/** Intervalo mínimo entre dois pedidos de zoom. */
const REZOOM_MS = 6000;
/** Cada etiqueta seguida ganha no máximo uma passada `seguir` a cada tanto (o resto vai para achar as novas). */
const FOLLOW_EVERY_MS = 150;

/** De onde vêm os quadros: o <video> da página ou os VideoFrames mandados ao worker. */
export interface FrameSource {
  atual(): Frame | null;
  /** Resolve quando chega um quadro novo (ou quando a fonte para). */
  esperar(): Promise<void>;
  /** Segura o quadro enquanto ele é lido; devolve quem solta. */
  segurar(q: Frame): () => void;
}

export interface Stats {
  passadas: number;
  porSegundo: number;
  mediaMs: number;
  leitores: number;
  video: string;
  inteiro: number;
  movendo: boolean;
  focos: number;
  nitidez: number;
  janelas: Record<string, number>;
}

function boxCorners(b: DOMRectReadOnly): Point[] {
  return [
    { x: b.left, y: b.top },
    { x: b.right, y: b.top },
    { x: b.right, y: b.bottom },
    { x: b.left, y: b.bottom },
  ];
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function box(c: Point[]): Box {
  const xs = c.map(p => p.x),
    ys = c.map(p => p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Cria e aquece `n` leitores (o celular fraco fica com um só: cada um ocupa memória). */
export async function warmUp(Ctor: NativeCtor, n = DETECTORS): Promise<NativeDetector[]> {
  const ds = Array.from({ length: Math.max(1, Math.min(n, DETECTORS)) }, () => new Ctor({ formats: ['qr_code'] }));
  try {
    const c =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(64, 64)
        : Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
    const bmp = await createImageBitmap(c);
    await Promise.all(ds.map(d => d.detect(bmp).catch(() => [])));
    bmp.close();
  } catch {
    /* aquecer é só para ganhar tempo */
  }
  return ds;
}

/** Quadros direto do <video>, contados pelo requestVideoFrameCallback. */
export function videoSource(video: HTMLVideoElement): FrameSource & { parar(): void } {
  let n = 0;
  let stopped = false;
  let wake: Array<() => void> = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const rvfc = (
    video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }
  ).requestVideoFrameCallback?.bind(video);
  const isNew = () => {
    if (stopped) return;
    n++;
    const a = wake;
    wake = [];
    for (const f of a) f();
    if (rvfc) rvfc(isNew);
    else timer = setTimeout(isNew, 33);
  };
  isNew();
  return {
    atual: () =>
      video.readyState >= 2 && video.videoWidth ? { img: video, w: video.videoWidth, h: video.videoHeight, n } : null,
    esperar: () =>
      new Promise<void>(r => {
        if (stopped) r();
        else wake.push(r);
      }),
    segurar: () => () => undefined,
    parar() {
      stopped = true;
      clearTimeout(timer);
      for (const f of wake) f();
      wake = [];
    },
  };
}

interface EngineOptions {
  baixar?: () => void;
  movendo?: () => boolean;
  /** Ponto (fração do vídeo, 0 a 1) onde a câmera deve focar. */
  aoFocar?: (p: { x: number; y: number }) => void;
  /** Ponto (fração do vídeo) de um QR pequeno que não lê nem focando: vale o zoom da câmera. */
  aoAmpliar?: (p: { x: number; y: number }) => void;
  /** Ritmo e limites do aparelho (aparelho.ts); sem ele, o do nível médio. */
  perfil?: DeviceProfile;
}

export function startEngine(
  all: NativeDetector[],
  source: FrameSource,
  onFound: (a: Detection[]) => void,
  opts: EngineOptions = {},
) {
  const profile = opts.perfil ?? profileFor('medio');
  const detectors = all.slice(0, Math.max(1, profile.leitores));
  const MAP_MS = profile.mapaMs;
  const budget = new Budget(profile.ocupacao, profile.maxPorS);
  let stopped = false;
  let paused = false;
  let wakeFromPause: Array<() => void> = [];
  let cropper: Cropper = createCropper();
  let cropFailures = 0;
  const schedule = new Schedule();
  const followed = new Map<string, { caixa: Box; em: number; passadaEm: number }>();
  /** Lados (pixels do vídeo) das etiquetas vistas por último, para a passada `inteiro`. */
  const sides: Array<{ lado: number; em: number }> = [];
  let doneFrame = -1;
  let done = new Set<string>();

  const est: Stats = {
    passadas: 0,
    porSegundo: 0,
    mediaMs: 0,
    leitores: 1,
    video: '',
    inteiro: 0,
    movendo: false,
    focos: 0,
    nitidez: 0,
    janelas: {},
  };

  // Mapa de atenção (GPU): focos onde há cara de QR ainda não lido, e a
  // nitidez do quadro (borrado de repente = celular mexendo).
  let mapAt = 0;
  let spots: Box[] = [];
  let previousSpots: Box[] = [];
  let avgSharpness = 0;
  let blurry = false;
  const recentReads: Array<{ caixa: Box; em: number }> = [];
  let stubborn: { cx: number; cy: number; desde: number } | null = null;
  let focusedAt = 0;
  let zoomedAt = 0;
  function updateMap(q: Frame, now: number) {
    if (now - mapAt < MAP_MS) return;
    mapAt = now;
    let data: Uint8Array | null = null;
    try {
      data = cropper.mapa(q);
    } catch {
      data = null;
    }
    if (!data) {
      spots = [];
      previousSpots = [];
      return;
    }
    while (recentReads.length && now - recentReads[0].em > 600) recentReads.shift();
    const mapSpots = spotsFromMap(
      data,
      q.w,
      q.h,
      recentReads.map(l => l.caixa),
    );
    // Só vale foco visto em dois mapas seguidos no mesmo lugar: textura
    // (teclado, tecido) pisca de um mapa para o outro, etiqueta fica.
    const fresh = mapSpots.map(f => f.caixa);
    spots = fresh.filter(f => previousSpots.some(a => overlaps(a, f)));
    previousSpots = fresh;
    est.focos = spots.length;
    const n = sharpness(data);
    if (n !== null) {
      blurry = avgSharpness > 0 && n < avgSharpness * 0.55;
      if (!blurry) avgSharpness = avgSharpness ? avgSharpness * 0.9 + n * 0.1 : n;
      est.nitidez = n;
    }
    // Foco teimoso (cara de QR que não lê): a câmera foca ali, sozinha.
    const f = spots[0];
    if (!f || (!opts.aoFocar && !opts.aoAmpliar)) {
      stubborn = null;
      return;
    }
    const cx = f.x + f.w / 2,
      cy = f.y + f.h / 2;
    const near =
      stubborn &&
      Math.abs(stubborn.cx - cx) < Math.max(f.w, q.w / 40) * 1.5 &&
      Math.abs(stubborn.cy - cy) < Math.max(f.h, q.h / 40) * 1.5;
    if (!near) {
      stubborn = { cx, cy, desde: now };
      return;
    }
    stubborn!.cx = cx;
    stubborn!.cy = cy;
    const age = now - stubborn!.desde;
    if (opts.aoFocar && age > STUBBORN_FOCUS_MS && now - focusedAt > REFOCUS_MS) {
      focusedAt = now;
      opts.aoFocar({ x: cx / q.w, y: cy / q.h });
    }
    // Focou e nem assim leu: QR pequeno perto do meio pede o zoom da câmera
    // (pixels de verdade, não ampliação), por uns segundos.
    const nx = cx / q.w,
      ny = cy / q.h;
    if (
      opts.aoAmpliar &&
      age > STUBBORN_FOCUS_MS + ZOOM_AFTER_MS &&
      now - zoomedAt > REZOOM_MS &&
      Math.max(f.w, f.h) < q.w * 0.05 &&
      Math.abs(nx - 0.5) < 0.22 &&
      Math.abs(ny - 0.5) < 0.22
    ) {
      zoomedAt = now;
      opts.aoAmpliar({ x: nx, y: ny });
    }
  }
  let windowT0 = performance.now(),
    windowN = 0;
  /** Largura do vídeo quando pediu para baixar: só pede de novo depois que a câmera trocou. */
  let droppedFrom = 0;
  let passesSinceDrop = 0;

  // Prova de leitores em paralelo: 1 por PROVA_MS, depois 2. Em muito
  // celular o ML Kit lê um por vez, e o segundo só disputa GPU com a tela.
  let active = 1;
  let trial: { fase: 0 | 1 | 2; t0: number; n: number; taxa2: number } = { fase: 0, t0: 0, n: 0, taxa2: 0 };
  let wakeSlots: Array<() => void> = [];
  function setActive(n: number) {
    active = n;
    est.leitores = n;
    const a = wakeSlots;
    wakeSlots = [];
    for (const f of a) f();
  }
  function countTrial(now: number) {
    if (trial.fase === 2 || detectors.length < 2) return;
    if (!trial.t0) {
      trial.t0 = now;
      trial.n = 0;
      return;
    }
    trial.n++;
    if (now - trial.t0 < TRIAL_MS) return;
    const rate = (trial.n * 1000) / (now - trial.t0);
    if (trial.fase === 0) {
      trial = { fase: 1, t0: now, n: 0, taxa2: rate };
      setActive(2);
    } else {
      trial.fase = 2;
      if (rate < trial.taxa2 * 1.25) setActive(1);
    }
  }

  function follow(now: number): Array<{ chave: string; caixa: Box }> {
    const out: Array<{ chave: string; caixa: Box }> = [];
    for (const [key, s] of followed) {
      if (now - s.em > FOLLOW_MS) followed.delete(key);
      else if (now - s.passadaEm >= FOLLOW_EVERY_MS) out.push({ chave: key, caixa: s.caixa });
    }
    return out;
  }

  function smallestSide(now: number): number | null {
    while (sides.length && now - sides[0].em > SIZE_MS) sides.shift();
    if (!sides.length) return null;
    let m = Infinity;
    for (const l of sides) m = Math.min(m, l.lado);
    return m;
  }

  /** A próxima janela ainda não lida neste quadro (ou null: todas já foram, espera o próximo). */
  function choose(q: Frame): ScanWindow | null {
    if (doneFrame !== q.n) {
      doneFrame = q.n;
      done = new Set();
    }
    const now = performance.now();
    updateMap(q, now);
    const moving = (opts.movendo?.() ?? false) || blurry;
    const fullMax = fullFor(smallestSide(now), q.w, q.h);
    est.movendo = moving;
    est.inteiro = fullMax;
    est.video = `${q.w}x${q.h}`;
    const followTargets = follow(now);
    for (let i = 0; i < 6; i++) {
      const j = schedule.proxima(q.w, q.h, followTargets, { movendo: moving, inteiroMax: fullMax, focos: spots });
      if (!done.has(j.id)) {
        done.add(j.id);
        if (j.id.startsWith('seguir:')) {
          const sg = followed.get(j.id.slice(7));
          if (sg) sg.passadaEm = now;
        }
        return j;
      }
    }
    return null;
  }

  /** Devolve quanto a passada levou (recorte + leitura), em ms. */
  async function pass(d: NativeDetector, q: Frame, j: ScanWindow): Promise<number> {
    let bmp: ImageBitmap;
    const start = performance.now();
    const release = source.segurar(q);
    try {
      bmp = await cropper.tirar(q, j);
      cropFailures = 0;
    } catch {
      if (++cropFailures >= 3) {
        cropper.fechar();
        cropper = recorte2d();
      }
      return performance.now() - start;
    } finally {
      release();
    }
    const t0 = performance.now();
    let r: Awaited<ReturnType<NativeDetector['detect']>> = [];
    try {
      r = await d.detect(bmp);
    } catch {
      /* quadro ruim */
    } finally {
      bmp.close();
    }
    const now = performance.now();
    const ms = now - t0;
    const total = now - start;
    if (stopped) return total;

    est.passadas++;
    est.mediaMs = est.mediaMs ? est.mediaMs * 0.9 + ms * 0.1 : ms;
    windowN++;
    if (now - windowT0 > 1000) {
      est.porSegundo = (windowN * 1000) / (now - windowT0);
      windowT0 = now;
      windowN = 0;
    }
    countTrial(now);
    budget.registrar(total);
    passesSinceDrop++;
    if (opts.baixar && passesSinceDrop > 40 && budget.mediaMs > SLOW_MS && q.w !== droppedFrom && stepBelow(q.w, q.h)) {
      droppedFrom = q.w;
      passesSinceDrop = 0;
      opts.baixar();
    }

    const found: Detection[] = [];
    for (const x of r) {
      const c = x.cornerPoints?.length === 4 ? x.cornerPoints : x.boundingBox ? boxCorners(x.boundingBox) : null;
      if (!c || !x.rawValue) continue;
      const corners = c.map(p => toVideo(j, p));
      found.push({ texto: x.rawValue, cantos: corners });
      const cx = box(corners);
      const side = Math.max(cx.w, cx.h);
      sides.push({ lado: side, em: now });
      recentReads.push({ caixa: cx, em: now });
      if (recentReads.length > 64) recentReads.shift();
      if (sides.length > 64) sides.shift();
      if (isSmall(side, q.w, q.h)) {
        followed.set(x.rawValue, { caixa: cx, em: now, passadaEm: followed.get(x.rawValue)?.passadaEm ?? 0 });
      } else followed.delete(x.rawValue);
    }
    if (found.length) {
      const passName = j.id.startsWith('seguir:') ? 'seguir' : j.id.replace(/\d(\+?)$/, '$1');
      est.janelas[passName] = (est.janelas[passName] ?? 0) + found.length;
    }
    onFound(found);
    return total;
  }

  async function work(d: NativeDetector, i: number) {
    while (!stopped) {
      if (paused) {
        await new Promise<void>(r => wakeFromPause.push(r));
        continue;
      }
      if (i >= active) {
        await new Promise<void>(r => wakeSlots.push(r));
        continue;
      }
      const q = source.atual();
      const j = q && choose(q);
      if (!q || !j) {
        await source.esperar();
        continue;
      }
      const ms = await pass(d, q, j);
      // Um quadro por vez e com folga: a câmera e a tela ficam com o resto.
      const waiting = budget.espera(ms, active);
      if (waiting > 0 && !stopped) await sleep(waiting);
    }
  }
  detectors.forEach((d, i) => void work(d, i));

  return {
    estatistica: () => est,
    /** Para de ler sem fechar nada (aba escondida, página salvando); `false` volta. */
    pausar(p: boolean) {
      paused = p;
      if (p) return;
      const a = wakeFromPause;
      wakeFromPause = [];
      for (const f of a) f();
    },
    parar() {
      stopped = true;
      setActive(0);
      this.pausar(false);
      cropper.fechar();
    },
  };
}
