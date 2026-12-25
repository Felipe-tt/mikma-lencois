import { sleep, Budget, profileFor, type DeviceProfile } from './device';
import { watchMotion } from './motion';
import { warmUp, startEngine, type Stats, type NativeCtor } from './motor';
import { videoSource } from './videoSource';
import { jsqrWindow, toVideo, type ScanWindow } from './windows';

/**
 * Acha QR codes num <video> e devolve o texto e os quatro cantos (em
 * pixels do vídeo, a partir do canto de cima à esquerda, no sentido do
 * relógio). No Chrome do Android usa o leitor do próprio aparelho, com o
 * motor de janelas (motor.ts) num worker; sem ele (iPhone, Firefox), o jsQR
 * num worker.
 */
export interface Point {
  x: number;
  y: number;
}
export interface Detection {
  texto: string;
  cantos: Point[];
}
/** Pedidos do motor à câmera (ver motor.ts). */
interface ScannerOptions {
  baixar?: () => void;
  aoFocar?: (p: Point) => void;
  aoAmpliar?: (p: Point) => void;
}

export interface Scanner {
  /** true: leitor do aparelho, que aguenta vídeo em 4K. */
  nativo: boolean;
  /** Começa a ler; `aoAchar` é chamado a cada passada, com o que ela achou (pode vir vazio). */
  iniciar(video: HTMLVideoElement, onFound: (a: Detection[]) => void, opts?: ScannerOptions): void;
  /** Para de ler sem fechar a câmera nem o leitor (aba escondida, página salvando); `false` volta. */
  pausar(p: boolean): void;
  estatistica(): Stats | null;
  fechar(): void;
}

function nativeCtor(): NativeCtor | undefined {
  return (globalThis as unknown as { BarcodeDetector?: NativeCtor }).BarcodeDetector;
}

type Rvfc = (cb: () => void) => number;
const rvfcOf = (v: HTMLVideoElement) =>
  (v as HTMLVideoElement & { requestVideoFrameCallback?: Rvfc }).requestVideoFrameCallback?.bind(v);

/**
 * O motor num worker: a página só entrega os quadros (VideoFrame, sem
 * cópia). Precisa do BarcodeDetector e do OffscreenCanvas dentro do worker;
 * se o worker não responder pronto em 4 s, fica com o motor na página.
 */
async function workerScanner(profile: DeviceProfile): Promise<(Scanner & { aoCair(f: () => void): void }) | null> {
  if (typeof Worker === 'undefined' || typeof VideoFrame === 'undefined') return null;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./motor.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  const ok = await new Promise<boolean>(resolve => {
    const t = setTimeout(() => resolve(false), 4000);
    worker.onmessage = (e: MessageEvent<{ tipo: string; ok?: boolean }>) => {
      if (e.data.tipo === 'pronto') {
        clearTimeout(t);
        resolve(!!e.data.ok);
      }
    };
    worker.onerror = () => {
      clearTimeout(t);
      resolve(false);
    };
    worker.postMessage({ tipo: 'iniciar', perfil: profile });
  });
  if (!ok) {
    worker.terminate();
    return null;
  }

  let stopped = false;
  let paused = false;
  let est: Stats | null = null;
  let mov: ReturnType<typeof watchMotion> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onCrash: (() => void) | null = null;
  return {
    nativo: true,
    aoCair(f) {
      onCrash = f;
    },
    iniciar(video, onFound, opts) {
      mov = watchMotion();
      // O worker morreu no meio (GPU perdida, falta de memória): quem chamou troca pelo motor na página.
      worker.onerror = () => {
        if (!stopped) onCrash?.();
      };
      worker.onmessage = (e: MessageEvent<{ tipo: string; achados?: Detection[]; est?: Stats; p?: Point }>) => {
        const m = e.data;
        if (m.tipo === 'achados' && m.achados && !stopped) onFound(m.achados);
        else if (m.tipo === 'estatistica') est = m.est ?? null;
        else if (m.tipo === 'baixar') opts?.baixar?.();
        else if (m.tipo === 'focar' && m.p) opts?.aoFocar?.(m.p);
        else if (m.tipo === 'ampliar' && m.p) opts?.aoAmpliar?.(m.p);
        else if (m.tipo === 'semTrilha' && !stopped) {
          clearInterval(timer);
          timer = undefined;
          send();
        }
      };
      // Melhor caminho: a câmera manda os quadros direto ao worker.
      const Proc = (
        globalThis as unknown as {
          MediaStreamTrackProcessor?: new (o: { track: MediaStreamTrack; maxBufferSize?: number }) => {
            readable: ReadableStream<VideoFrame>;
          };
        }
      ).MediaStreamTrackProcessor;
      const track = (video.srcObject as MediaStream | null)?.getVideoTracks?.()[0];
      let sentTrack = false;
      if (Proc && track) {
        try {
          const { readable } = new Proc({ track, maxBufferSize: 1 });
          worker.postMessage({ tipo: 'trilha', quadros: readable, retrato: video.videoHeight > video.videoWidth }, [
            readable,
          ]);
          sentTrack = true;
        } catch {
          /* sem stream transferível: vai pelo <video> */
        }
      }
      let lastMoving = false;
      if (sentTrack) {
        timer = setInterval(() => {
          const m = mov?.movendo() ?? false;
          if (m !== lastMoving) {
            lastMoving = m;
            worker.postMessage({ tipo: 'movendo', movendo: m });
          }
        }, 50);
      }

      const rvfc = rvfcOf(video);
      let last = -1;
      const send = () => {
        if (stopped) return;
        // Sem requestVideoFrameCallback, o mesmo quadro não vai duas vezes.
        if (
          !paused &&
          video.readyState >= 2 &&
          video.videoWidth &&
          (rvfc !== undefined || video.currentTime !== last)
        ) {
          last = video.currentTime;
          try {
            const frame = new VideoFrame(video);
            worker.postMessage({ tipo: 'quadro', quadro: frame, movendo: mov?.movendo() ?? false }, [frame]);
          } catch {
            /* quadro ainda não pronto */
          }
        }
        if (rvfc) rvfc(send);
        else timer = setTimeout(send, 33);
      };
      if (!sentTrack) send();
    },
    estatistica: () => est,
    pausar(p) {
      if (p === paused || stopped) return;
      paused = p;
      worker.postMessage({ tipo: 'pausar', pausado: p });
    },
    fechar() {
      stopped = true;
      clearTimeout(timer);
      clearInterval(timer);
      mov?.parar();
      worker.postMessage({ tipo: 'parar' });
      worker.terminate();
    },
  };
}

/** O motor na própria página (Android sem o leitor dentro do worker). */
async function pageScanner(profile: DeviceProfile): Promise<Scanner | null> {
  const Ctor = nativeCtor();
  if (!Ctor) return null;
  try {
    const formats = await Ctor.getSupportedFormats?.();
    if (formats && !formats.includes('qr_code')) return null;
    const detectors = await warmUp(Ctor, profile.leitores);
    let engine: ReturnType<typeof startEngine> | null = null;
    let source: ReturnType<typeof videoSource> | null = null;
    let mov: ReturnType<typeof watchMotion> | null = null;
    const release = () => {
      engine?.parar();
      source?.parar();
      mov?.parar();
      engine = null;
      source = null;
      mov = null;
    };
    return {
      nativo: true,
      iniciar(video, onFound, opts) {
        release();
        source = videoSource(video);
        mov = watchMotion();
        const m = mov;
        engine = startEngine(detectors, source, onFound, { ...opts, perfil: profile, movendo: () => m.movendo() });
      },
      pausar: p => engine?.pausar(p),
      estatistica: () => engine?.estatistica() ?? null,
      fechar: release,
    };
  } catch {
    return null;
  }
}

async function nativeScanner(profile: DeviceProfile): Promise<Scanner | null> {
  if (!nativeCtor()) return null;
  const w = await workerScanner(profile);
  if (!w) return pageScanner(profile);
  let current: Scanner = w;
  let isClosed = false;
  let paused = false;
  return {
    nativo: true,
    iniciar(video, onFound, opts) {
      w.aoCair(async () => {
        w.fechar();
        const p = await pageScanner(profile);
        if (!p) return;
        if (isClosed) {
          p.fechar();
          return;
        }
        current = p;
        p.iniciar(video, onFound, opts);
        p.pausar(paused);
      });
      w.iniciar(video, onFound, opts);
    },
    pausar(p) {
      paused = p;
      current.pausar(p);
    },
    estatistica: () => current.estatistica(),
    fechar() {
      isClosed = true;
      current.fechar();
    },
  };
}

/** Lado maior da imagem mandada ao jsQR: menor lê mais rápido, maior pega etiqueta longe. */
const JSQR_SIDE = { fraco: 560, medio: 720, forte: 720 } as const;

/**
 * jsQR num worker. A página só embrulha o quadro da câmera (VideoFrame,
 * sem cópia) e o transfere ao worker, que recorta, reduz e tira os pixels
 * lá; sem VideoFrame, manda um ImageBitmap já recortado. Um quadro por vez, e com
 * folga entre um e outro (Orcamento): o jsQR roda na CPU, e no celular
 * fraco ler sem parar trava a câmera. Navegador sem OffscreenCanvas no
 * worker: tira os pixels aqui, do jeito antigo.
 */
function jsqrWorkerScanner(profile: DeviceProfile): Scanner | null {
  if (typeof Worker === 'undefined') return null;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./qr.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let viaFrame = typeof VideoFrame !== 'undefined';
  let viaBitmap = typeof createImageBitmap === 'function';
  let seq = 0;
  let turn = 0;
  let stopped = false;
  let paused = false;
  let wake: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const budget = new Budget(profile.ocupacao, Math.min(profile.maxPorS, 15));
  const side = JSQR_SIDE[profile.nivel];
  const waiting = new Map<number, (r: { achado: Detection | null; semCanvas?: boolean }) => void>();
  worker.onmessage = (e: MessageEvent<{ id: number; achado: Detection | null; semCanvas?: boolean }>) => {
    waiting.get(e.data.id)?.(e.data);
    waiting.delete(e.data.id);
  };
  function request(msg: object, transfer: Transferable[]) {
    const id = ++seq;
    return new Promise<{ achado: Detection | null; semCanvas?: boolean }>(resolve => {
      waiting.set(id, resolve);
      worker.postMessage({ id, ...msg }, transfer);
    });
  }
  async function viaPixels(video: HTMLVideoElement, j: ScanWindow) {
    if (!canvas) {
      canvas = document.createElement('canvas');
      ctx = canvas.getContext('2d', { willReadFrequently: true });
    }
    if (!ctx) return { achado: null };
    if (canvas.width !== j.ow) canvas.width = j.ow;
    if (canvas.height !== j.oh) canvas.height = j.oh;
    ctx.drawImage(video, j.x, j.y, j.w, j.h, 0, 0, j.ow, j.oh);
    const pixels = ctx.getImageData(0, 0, j.ow, j.oh).data.buffer;
    return request({ largura: j.ow, altura: j.oh, pixels }, [pixels]);
  }
  async function read(video: HTMLVideoElement): Promise<Detection[]> {
    const vw = video.videoWidth,
      vh = video.videoHeight;
    if (!vw || !vh) return [];
    const j = jsqrWindow(turn++, vw, vh, side);
    let r: { achado: Detection | null; semCanvas?: boolean } | null = null;
    if (viaFrame) {
      try {
        const frame = new VideoFrame(video);
        r = await request({ quadro: frame, j: { x: j.x, y: j.y, w: j.w, h: j.h, ow: j.ow, oh: j.oh } }, [frame]);
        if (r.semCanvas) {
          viaFrame = false;
          r = null;
        }
      } catch {
        viaFrame = false;
      }
    }
    if (!r && viaBitmap) {
      try {
        const bitmap = await createImageBitmap(video, j.x, j.y, j.w, j.h, {
          resizeWidth: j.ow,
          resizeHeight: j.oh,
          resizeQuality: 'low',
        });
        if (bitmap.width !== j.ow || bitmap.height !== j.oh) {
          // Navegador que ignora o tamanho pedido: o worker leria a imagem cheia.
          bitmap.close();
          viaBitmap = false;
        } else {
          r = await request({ bitmap }, [bitmap]);
          if (r.semCanvas) {
            viaBitmap = false;
            r = null;
          }
        }
      } catch {
        viaBitmap = false;
      }
    }
    if (!r) r = await viaPixels(video, j);
    const a = r.achado;
    return a ? [{ texto: a.texto, cantos: a.cantos.map(p => toVideo(j, p)) }] : [];
  }
  return {
    nativo: false,
    iniciar(video, onFound) {
      const rvfc = rvfcOf(video);
      const nextFrame = () =>
        new Promise<void>(r => {
          if (rvfc) rvfc(() => r());
          else timer = setTimeout(r, 33);
        });
      const loop = async () => {
        while (!stopped) {
          if (paused || document.hidden) {
            await new Promise<void>(r => {
              wake = r;
              timer = setTimeout(r, 500);
            });
            continue;
          }
          await nextFrame();
          if (stopped || paused) continue;
          if (video.readyState < 2) continue;
          const t0 = performance.now();
          try {
            onFound(await read(video));
          } catch {
            /* quadro ruim */
          }
          const ms = performance.now() - t0;
          budget.registrar(ms);
          const slack = budget.espera(ms);
          if (slack > 0 && !stopped) await sleep(slack);
        }
      };
      void loop();
    },
    pausar(p) {
      paused = p;
      if (!p) {
        wake?.();
        wake = null;
      }
    },
    estatistica: () => null,
    fechar() {
      stopped = true;
      clearTimeout(timer);
      wake?.();
      worker.terminate();
      for (const r of waiting.values()) r({ achado: null });
      waiting.clear();
    },
  };
}

/** O leitor do aparelho (num worker, se der) ou o jsQR, com o ritmo do aparelho. */
export async function createScanner(profile: DeviceProfile = profileFor('medio')): Promise<Scanner | null> {
  return (await nativeScanner(profile)) ?? jsqrWorkerScanner(profile);
}
