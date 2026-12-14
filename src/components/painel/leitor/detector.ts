import { aquecer, iniciarMotor, type Estatistica, type NativoCtor } from './motor';

/**
 * Acha QR codes num <video> e devolve o texto e os quatro cantos (em
 * pixels do vídeo, a partir do canto de cima à esquerda, no sentido do
 * relógio). No Chrome do Android usa o leitor do próprio aparelho, com o
 * motor de janelas (motor.ts); sem ele (iPhone, Firefox), o jsQR num worker.
 */
export type Ponto = { x: number; y: number };
export type Achado = { texto: string; cantos: Ponto[] };
export interface Leitor {
  /** true: leitor do aparelho, que aguenta vídeo em 4K. */
  nativo: boolean
  /** Começa a ler; `aoAchar` é chamado a cada passada, com o que ela achou (pode vir vazio). */
  iniciar(video: HTMLVideoElement, aoAchar: (a: Achado[]) => void, opts?: { baixar?: () => void }): void
  estatistica(): Estatistica | null
  fechar(): void
}

function nativoCtor(): NativoCtor | undefined {
  return (globalThis as unknown as { BarcodeDetector?: NativoCtor }).BarcodeDetector;
}

async function leitorNativo(): Promise<Leitor | null> {
  const Ctor = nativoCtor();
  if (!Ctor) return null;
  try {
    const formatos = await Ctor.getSupportedFormats?.();
    if (formatos && !formatos.includes('qr_code')) return null;
    const leitores = await aquecer(Ctor);
    let motor: ReturnType<typeof iniciarMotor> | null = null;
    return {
      nativo: true,
      iniciar(video, aoAchar, opts) { motor?.parar(); motor = iniciarMotor(leitores, video, aoAchar, opts); },
      estatistica: () => motor?.estatistica() ?? null,
      fechar() { motor?.parar(); motor = null; },
    };
  } catch {
    return null;
  }
}

/** Lado maior do quadro mandado ao worker: menor lê mais rápido, maior pega etiqueta longe. */
const LADO_WORKER = 720;

function leitorWorker(): Leitor | null {
  if (typeof Worker === 'undefined') return null;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./qr.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  const tela = document.createElement('canvas');
  const ctx = tela.getContext('2d', { willReadFrequently: true });
  if (!ctx) { worker.terminate(); return null; }
  let seq = 0;
  let parar = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const espera = new Map<number, (a: Achado | null) => void>();
  worker.onmessage = (e: MessageEvent<{ id: number; achado: Achado | null }>) => {
    espera.get(e.data.id)?.(e.data.achado);
    espera.delete(e.data.id);
  };
  function ler(video: HTMLVideoElement): Promise<Achado[]> {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return Promise.resolve([]);
    const escala = Math.min(1, LADO_WORKER / Math.max(vw, vh));
    const w = Math.round(vw * escala), h = Math.round(vh * escala);
    if (tela.width !== w) tela.width = w;
    if (tela.height !== h) tela.height = h;
    ctx!.drawImage(video, 0, 0, w, h);
    const pixels = ctx!.getImageData(0, 0, w, h).data.buffer;
    const id = ++seq;
    return new Promise<Achado[]>(resolve => {
      espera.set(id, a => resolve(a ? [{ texto: a.texto, cantos: a.cantos.map(p => ({ x: p.x / escala, y: p.y / escala })) }] : []));
      worker.postMessage({ id, largura: w, altura: h, pixels }, [pixels]);
    });
  }
  return {
    nativo: false,
    iniciar(video, aoAchar) {
      const rvfc = (video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback?.bind(video);
      const passo = async () => {
        if (parar) return;
        if (video.readyState >= 2) {
          try { aoAchar(await ler(video)); } catch { /* quadro ruim */ }
        }
        if (parar) return;
        if (rvfc) rvfc(passo); else timer = setTimeout(passo, 0);
      };
      void passo();
    },
    estatistica: () => null,
    fechar() {
      parar = true;
      clearTimeout(timer);
      worker.terminate();
      for (const r of espera.values()) r(null);
      espera.clear();
    },
  };
}

export async function criarLeitor(): Promise<Leitor | null> {
  return (await leitorNativo()) ?? leitorWorker();
}
