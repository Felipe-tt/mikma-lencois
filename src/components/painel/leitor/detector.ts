/**
 * Acha QR codes num <video> e devolve o texto e os quatro cantos (em
 * pixels do vídeo, a partir do canto de cima à esquerda, no sentido do
 * relógio). Usa o leitor do próprio navegador quando existe (Chrome no
 * Android, rápido) e, senão, o jsQR num worker (iPhone, Firefox).
 */
export type Ponto = { x: number; y: number };
export type Achado = { texto: string; cantos: Ponto[] };
export interface Detector {
  /** true: leitor do navegador (pode ler sem parar); false: worker (mais lento). */
  nativo: boolean
  ler(video: HTMLVideoElement): Promise<Achado[]>
  fechar(): void
}

type Nativo = {
  detect(src: CanvasImageSource): Promise<Array<{ rawValue: string; cornerPoints?: Ponto[]; boundingBox?: DOMRectReadOnly }>>
};
type NativoCtor = {
  new (opts: { formats: string[] }): Nativo
  getSupportedFormats?: () => Promise<string[]>
};

function nativoCtor(): NativoCtor | undefined {
  return (globalThis as unknown as { BarcodeDetector?: NativoCtor }).BarcodeDetector;
}

function cantosDaCaixa(b: DOMRectReadOnly): Ponto[] {
  return [{ x: b.left, y: b.top }, { x: b.right, y: b.top }, { x: b.right, y: b.bottom }, { x: b.left, y: b.bottom }];
}

async function detectorNativo(): Promise<Detector | null> {
  const Ctor = nativoCtor();
  if (!Ctor) return null;
  try {
    const formatos = await Ctor.getSupportedFormats?.();
    if (formatos && !formatos.includes('qr_code')) return null;
    const d = new Ctor({ formats: ['qr_code'] });
    return {
      nativo: true,
      async ler(video) {
        const r = await d.detect(video);
        return r.map(x => ({
          texto: x.rawValue,
          cantos: x.cornerPoints?.length === 4 ? x.cornerPoints.map(p => ({ x: p.x, y: p.y })) : x.boundingBox ? cantosDaCaixa(x.boundingBox) : [],
        })).filter(x => x.cantos.length === 4);
      },
      fechar() { /* nada a soltar */ },
    };
  } catch {
    return null;
  }
}

/** Lado maior do quadro mandado ao worker: menor lê mais rápido, maior pega etiqueta longe. */
const LADO_WORKER = 720;

function detectorWorker(): Detector | null {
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
  const espera = new Map<number, (a: Achado | null) => void>();
  worker.onmessage = (e: MessageEvent<{ id: number; achado: Achado | null }>) => {
    espera.get(e.data.id)?.(e.data.achado);
    espera.delete(e.data.id);
  };
  return {
    nativo: false,
    ler(video) {
      const vw = video.videoWidth, vh = video.videoHeight;
      if (!vw || !vh) return Promise.resolve([]);
      const escala = Math.min(1, LADO_WORKER / Math.max(vw, vh));
      const w = Math.round(vw * escala), h = Math.round(vh * escala);
      if (tela.width !== w) tela.width = w;
      if (tela.height !== h) tela.height = h;
      ctx.drawImage(video, 0, 0, w, h);
      const pixels = ctx.getImageData(0, 0, w, h).data.buffer;
      const id = ++seq;
      return new Promise<Achado[]>(resolve => {
        espera.set(id, a => resolve(a ? [{ texto: a.texto, cantos: a.cantos.map(p => ({ x: p.x / escala, y: p.y / escala })) }] : []));
        worker.postMessage({ id, largura: w, altura: h, pixels }, [pixels]);
      });
    },
    fechar() {
      worker.terminate();
      for (const r of espera.values()) r(null);
      espera.clear();
    },
  };
}

export async function criarDetector(): Promise<Detector | null> {
  return (await detectorNativo()) ?? detectorWorker();
}
