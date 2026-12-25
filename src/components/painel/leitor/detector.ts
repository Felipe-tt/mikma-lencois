import { dormir, Orcamento, perfilDo, type Perfil } from './aparelho';
import { janelaJsqr, paraVideo, type Janela } from './janelas';
import { aquecer, fonteVideo, iniciarMotor, type Estatistica, type NativoCtor } from './motor';
import { vigiarMovimento } from './movimento';

/**
 * Acha QR codes num <video> e devolve o texto e os quatro cantos (em
 * pixels do vídeo, a partir do canto de cima à esquerda, no sentido do
 * relógio). No Chrome do Android usa o leitor do próprio aparelho, com o
 * motor de janelas (motor.ts) num worker; sem ele (iPhone, Firefox), o jsQR
 * num worker.
 */
export interface Ponto {
  x: number;
  y: number;
}
export interface Achado {
  texto: string;
  cantos: Ponto[];
}
/** Pedidos do motor à câmera (ver motor.ts). */
export interface OpcoesLeitor {
  baixar?: () => void;
  aoFocar?: (p: Ponto) => void;
  aoAmpliar?: (p: Ponto) => void;
}

export interface Leitor {
  /** true: leitor do aparelho, que aguenta vídeo em 4K. */
  nativo: boolean;
  /** Começa a ler; `aoAchar` é chamado a cada passada, com o que ela achou (pode vir vazio). */
  iniciar(video: HTMLVideoElement, aoAchar: (a: Achado[]) => void, opts?: OpcoesLeitor): void;
  /** Para de ler sem fechar a câmera nem o leitor (aba escondida, página salvando); `false` volta. */
  pausar(p: boolean): void;
  estatistica(): Estatistica | null;
  fechar(): void;
}

function nativoCtor(): NativoCtor | undefined {
  return (globalThis as unknown as { BarcodeDetector?: NativoCtor }).BarcodeDetector;
}

type Rvfc = (cb: () => void) => number;
const rvfcDe = (v: HTMLVideoElement) =>
  (v as HTMLVideoElement & { requestVideoFrameCallback?: Rvfc }).requestVideoFrameCallback?.bind(v);

/**
 * O motor num worker: a página só entrega os quadros (VideoFrame, sem
 * cópia). Precisa do BarcodeDetector e do OffscreenCanvas dentro do worker;
 * se o worker não responder pronto em 4 s, fica com o motor na página.
 */
async function leitorEmWorker(perfil: Perfil): Promise<(Leitor & { aoCair(f: () => void): void }) | null> {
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
    worker.postMessage({ tipo: 'iniciar', perfil });
  });
  if (!ok) {
    worker.terminate();
    return null;
  }

  let parar = false;
  let pausado = false;
  let est: Estatistica | null = null;
  let mov: ReturnType<typeof vigiarMovimento> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let caiu: (() => void) | null = null;
  return {
    nativo: true,
    aoCair(f) {
      caiu = f;
    },
    iniciar(video, aoAchar, opts) {
      mov = vigiarMovimento();
      // O worker morreu no meio (GPU perdida, falta de memória): quem chamou troca pelo motor na página.
      worker.onerror = () => {
        if (!parar) caiu?.();
      };
      worker.onmessage = (e: MessageEvent<{ tipo: string; achados?: Achado[]; est?: Estatistica; p?: Ponto }>) => {
        const m = e.data;
        if (m.tipo === 'achados' && m.achados && !parar) aoAchar(m.achados);
        else if (m.tipo === 'estatistica') est = m.est ?? null;
        else if (m.tipo === 'baixar') opts?.baixar?.();
        else if (m.tipo === 'focar' && m.p) opts?.aoFocar?.(m.p);
        else if (m.tipo === 'ampliar' && m.p) opts?.aoAmpliar?.(m.p);
        else if (m.tipo === 'semTrilha' && !parar) {
          clearInterval(timer);
          timer = undefined;
          enviar();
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
      const trilha = (video.srcObject as MediaStream | null)?.getVideoTracks?.()[0];
      let mandouTrilha = false;
      if (Proc && trilha) {
        try {
          const { readable } = new Proc({ track: trilha, maxBufferSize: 1 });
          worker.postMessage({ tipo: 'trilha', quadros: readable, retrato: video.videoHeight > video.videoWidth }, [
            readable,
          ]);
          mandouTrilha = true;
        } catch {
          /* sem stream transferível: vai pelo <video> */
        }
      }
      let ultimoMov = false;
      if (mandouTrilha) {
        timer = setInterval(() => {
          const m = mov?.movendo() ?? false;
          if (m !== ultimoMov) {
            ultimoMov = m;
            worker.postMessage({ tipo: 'movendo', movendo: m });
          }
        }, 50);
      }

      const rvfc = rvfcDe(video);
      let ultimo = -1;
      const enviar = () => {
        if (parar) return;
        // Sem requestVideoFrameCallback, o mesmo quadro não vai duas vezes.
        if (
          !pausado &&
          video.readyState >= 2 &&
          video.videoWidth &&
          (rvfc !== undefined || video.currentTime !== ultimo)
        ) {
          ultimo = video.currentTime;
          try {
            const quadro = new VideoFrame(video);
            worker.postMessage({ tipo: 'quadro', quadro, movendo: mov?.movendo() ?? false }, [quadro]);
          } catch {
            /* quadro ainda não pronto */
          }
        }
        if (rvfc) rvfc(enviar);
        else timer = setTimeout(enviar, 33);
      };
      if (!mandouTrilha) enviar();
    },
    estatistica: () => est,
    pausar(p) {
      if (p === pausado || parar) return;
      pausado = p;
      worker.postMessage({ tipo: 'pausar', pausado: p });
    },
    fechar() {
      parar = true;
      clearTimeout(timer);
      clearInterval(timer);
      mov?.parar();
      worker.postMessage({ tipo: 'parar' });
      worker.terminate();
    },
  };
}

/** O motor na própria página (Android sem o leitor dentro do worker). */
async function leitorNaPagina(perfil: Perfil): Promise<Leitor | null> {
  const Ctor = nativoCtor();
  if (!Ctor) return null;
  try {
    const formatos = await Ctor.getSupportedFormats?.();
    if (formatos && !formatos.includes('qr_code')) return null;
    const leitores = await aquecer(Ctor, perfil.leitores);
    let motor: ReturnType<typeof iniciarMotor> | null = null;
    let fonte: ReturnType<typeof fonteVideo> | null = null;
    let mov: ReturnType<typeof vigiarMovimento> | null = null;
    const soltar = () => {
      motor?.parar();
      fonte?.parar();
      mov?.parar();
      motor = null;
      fonte = null;
      mov = null;
    };
    return {
      nativo: true,
      iniciar(video, aoAchar, opts) {
        soltar();
        fonte = fonteVideo(video);
        mov = vigiarMovimento();
        const m = mov;
        motor = iniciarMotor(leitores, fonte, aoAchar, { ...opts, perfil, movendo: () => m.movendo() });
      },
      pausar: p => motor?.pausar(p),
      estatistica: () => motor?.estatistica() ?? null,
      fechar: soltar,
    };
  } catch {
    return null;
  }
}

async function leitorNativo(perfil: Perfil): Promise<Leitor | null> {
  if (!nativoCtor()) return null;
  const w = await leitorEmWorker(perfil);
  if (!w) return leitorNaPagina(perfil);
  let atual: Leitor = w;
  let fechado = false;
  let pausado = false;
  return {
    nativo: true,
    iniciar(video, aoAchar, opts) {
      w.aoCair(async () => {
        w.fechar();
        const p = await leitorNaPagina(perfil);
        if (!p) return;
        if (fechado) {
          p.fechar();
          return;
        }
        atual = p;
        p.iniciar(video, aoAchar, opts);
        p.pausar(pausado);
      });
      w.iniciar(video, aoAchar, opts);
    },
    pausar(p) {
      pausado = p;
      atual.pausar(p);
    },
    estatistica: () => atual.estatistica(),
    fechar() {
      fechado = true;
      atual.fechar();
    },
  };
}

/** Lado maior da imagem mandada ao jsQR: menor lê mais rápido, maior pega etiqueta longe. */
const LADO_JSQR = { fraco: 560, medio: 720, forte: 720 } as const;

/**
 * jsQR num worker. A página só embrulha o quadro da câmera (VideoFrame,
 * sem cópia) e o transfere ao worker, que recorta, reduz e tira os pixels
 * lá; sem VideoFrame, manda um ImageBitmap já recortado. Um quadro por vez, e com
 * folga entre um e outro (Orcamento): o jsQR roda na CPU, e no celular
 * fraco ler sem parar trava a câmera. Navegador sem OffscreenCanvas no
 * worker: tira os pixels aqui, do jeito antigo.
 */
function leitorWorker(perfil: Perfil): Leitor | null {
  if (typeof Worker === 'undefined') return null;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./qr.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  let tela: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let porQuadro = typeof VideoFrame !== 'undefined';
  let porBitmap = typeof createImageBitmap === 'function';
  let seq = 0;
  let vez = 0;
  let parar = false;
  let pausado = false;
  let acordar: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const orcamento = new Orcamento(perfil.ocupacao, Math.min(perfil.maxPorS, 15));
  const lado = LADO_JSQR[perfil.nivel];
  const espera = new Map<number, (r: { achado: Achado | null; semCanvas?: boolean }) => void>();
  worker.onmessage = (e: MessageEvent<{ id: number; achado: Achado | null; semCanvas?: boolean }>) => {
    espera.get(e.data.id)?.(e.data);
    espera.delete(e.data.id);
  };
  function pedir(msg: object, transferir: Transferable[]) {
    const id = ++seq;
    return new Promise<{ achado: Achado | null; semCanvas?: boolean }>(resolve => {
      espera.set(id, resolve);
      worker.postMessage({ id, ...msg }, transferir);
    });
  }
  async function porPixels(video: HTMLVideoElement, j: Janela) {
    if (!tela) {
      tela = document.createElement('canvas');
      ctx = tela.getContext('2d', { willReadFrequently: true });
    }
    if (!ctx) return { achado: null };
    if (tela.width !== j.ow) tela.width = j.ow;
    if (tela.height !== j.oh) tela.height = j.oh;
    ctx.drawImage(video, j.x, j.y, j.w, j.h, 0, 0, j.ow, j.oh);
    const pixels = ctx.getImageData(0, 0, j.ow, j.oh).data.buffer;
    return pedir({ largura: j.ow, altura: j.oh, pixels }, [pixels]);
  }
  async function ler(video: HTMLVideoElement): Promise<Achado[]> {
    const vw = video.videoWidth,
      vh = video.videoHeight;
    if (!vw || !vh) return [];
    const j = janelaJsqr(vez++, vw, vh, lado);
    let r: { achado: Achado | null; semCanvas?: boolean } | null = null;
    if (porQuadro) {
      try {
        const quadro = new VideoFrame(video);
        r = await pedir({ quadro, j: { x: j.x, y: j.y, w: j.w, h: j.h, ow: j.ow, oh: j.oh } }, [quadro]);
        if (r.semCanvas) {
          porQuadro = false;
          r = null;
        }
      } catch {
        porQuadro = false;
      }
    }
    if (!r && porBitmap) {
      try {
        const bitmap = await createImageBitmap(video, j.x, j.y, j.w, j.h, {
          resizeWidth: j.ow,
          resizeHeight: j.oh,
          resizeQuality: 'low',
        });
        if (bitmap.width !== j.ow || bitmap.height !== j.oh) {
          // Navegador que ignora o tamanho pedido: o worker leria a imagem cheia.
          bitmap.close();
          porBitmap = false;
        } else {
          r = await pedir({ bitmap }, [bitmap]);
          if (r.semCanvas) {
            porBitmap = false;
            r = null;
          }
        }
      } catch {
        porBitmap = false;
      }
    }
    if (!r) r = await porPixels(video, j);
    const a = r.achado;
    return a ? [{ texto: a.texto, cantos: a.cantos.map(p => paraVideo(j, p)) }] : [];
  }
  return {
    nativo: false,
    iniciar(video, aoAchar) {
      const rvfc = rvfcDe(video);
      const proximoQuadro = () =>
        new Promise<void>(r => {
          if (rvfc) rvfc(() => r());
          else timer = setTimeout(r, 33);
        });
      const laco = async () => {
        while (!parar) {
          if (pausado || document.hidden) {
            await new Promise<void>(r => {
              acordar = r;
              timer = setTimeout(r, 500);
            });
            continue;
          }
          await proximoQuadro();
          if (parar || pausado) continue;
          if (video.readyState < 2) continue;
          const t0 = performance.now();
          try {
            aoAchar(await ler(video));
          } catch {
            /* quadro ruim */
          }
          const ms = performance.now() - t0;
          orcamento.registrar(ms);
          const folga = orcamento.espera(ms);
          if (folga > 0 && !parar) await dormir(folga);
        }
      };
      void laco();
    },
    pausar(p) {
      pausado = p;
      if (!p) {
        acordar?.();
        acordar = null;
      }
    },
    estatistica: () => null,
    fechar() {
      parar = true;
      clearTimeout(timer);
      acordar?.();
      worker.terminate();
      for (const r of espera.values()) r({ achado: null });
      espera.clear();
    },
  };
}

/** O leitor do aparelho (num worker, se der) ou o jsQR, com o ritmo do aparelho. */
export async function criarLeitor(perfil: Perfil = perfilDo('medio')): Promise<Leitor | null> {
  return (await leitorNativo(perfil)) ?? leitorWorker(perfil);
}
