import { aquecer, fonteVideo, iniciarMotor, type Estatistica, type NativoCtor } from './motor';
import { vigiarMovimento } from './movimento';

/**
 * Acha QR codes num <video> e devolve o texto e os quatro cantos (em
 * pixels do vídeo, a partir do canto de cima à esquerda, no sentido do
 * relógio). No Chrome do Android usa o leitor do próprio aparelho, com o
 * motor de janelas (motor.ts) num worker; sem ele (iPhone, Firefox), o jsQR
 * num worker.
 */
export type Ponto = { x: number; y: number };
export type Achado = { texto: string; cantos: Ponto[] };
/** Pedidos do motor à câmera (ver motor.ts). */
export type OpcoesLeitor = { baixar?: () => void; aoFocar?: (p: Ponto) => void; aoAmpliar?: (p: Ponto) => void };

export interface Leitor {
  /** true: leitor do aparelho, que aguenta vídeo em 4K. */
  nativo: boolean
  /** Começa a ler; `aoAchar` é chamado a cada passada, com o que ela achou (pode vir vazio). */
  iniciar(video: HTMLVideoElement, aoAchar: (a: Achado[]) => void, opts?: OpcoesLeitor): void
  estatistica(): Estatistica | null
  fechar(): void
}

function nativoCtor(): NativoCtor | undefined {
  return (globalThis as unknown as { BarcodeDetector?: NativoCtor }).BarcodeDetector;
}

type Rvfc = (cb: () => void) => number;
const rvfcDe = (v: HTMLVideoElement) => (v as HTMLVideoElement & { requestVideoFrameCallback?: Rvfc }).requestVideoFrameCallback?.bind(v);

/**
 * O motor num worker: a página só entrega os quadros (VideoFrame, sem
 * cópia). Precisa do BarcodeDetector e do OffscreenCanvas dentro do worker;
 * se o worker não responder pronto em 4 s, fica com o motor na página.
 */
async function leitorEmWorker(): Promise<(Leitor & { aoCair(f: () => void): void }) | null> {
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
      if (e.data.tipo === 'pronto') { clearTimeout(t); resolve(!!e.data.ok); }
    };
    worker.onerror = () => { clearTimeout(t); resolve(false); };
    worker.postMessage({ tipo: 'iniciar' });
  });
  if (!ok) { worker.terminate(); return null; }

  let parar = false;
  let est: Estatistica | null = null;
  let mov: ReturnType<typeof vigiarMovimento> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let caiu: (() => void) | null = null;
  return {
    nativo: true,
    aoCair(f) { caiu = f; },
    iniciar(video, aoAchar, opts) {
      mov = vigiarMovimento();
      // O worker morreu no meio (GPU perdida, falta de memória): quem chamou troca pelo motor na página.
      worker.onerror = () => { if (!parar) caiu?.(); };
      worker.onmessage = (e: MessageEvent<{ tipo: string; achados?: Achado[]; est?: Estatistica; p?: Ponto }>) => {
        const m = e.data;
        if (m.tipo === 'achados' && m.achados && !parar) aoAchar(m.achados);
        else if (m.tipo === 'estatistica') est = m.est ?? null;
        else if (m.tipo === 'baixar') opts?.baixar?.();
        else if (m.tipo === 'focar' && m.p) opts?.aoFocar?.(m.p);
        else if (m.tipo === 'ampliar' && m.p) opts?.aoAmpliar?.(m.p);
        else if (m.tipo === 'semTrilha' && !parar) { clearInterval(timer); timer = undefined; enviar(); }
      };
      // Melhor caminho: a câmera manda os quadros direto ao worker.
      const Proc = (globalThis as unknown as { MediaStreamTrackProcessor?: new (o: { track: MediaStreamTrack; maxBufferSize?: number }) => { readable: ReadableStream<VideoFrame> } }).MediaStreamTrackProcessor;
      const trilha = (video.srcObject as MediaStream | null)?.getVideoTracks?.()[0];
      let mandouTrilha = false;
      if (Proc && trilha) {
        try {
          const { readable } = new Proc({ track: trilha, maxBufferSize: 1 });
          worker.postMessage({ tipo: 'trilha', quadros: readable, retrato: video.videoHeight > video.videoWidth }, [readable]);
          mandouTrilha = true;
        } catch { /* sem stream transferível: vai pelo <video> */ }
      }
      let ultimoMov = false;
      if (mandouTrilha) {
        timer = setInterval(() => {
          const m = mov?.movendo() ?? false;
          if (m !== ultimoMov) { ultimoMov = m; worker.postMessage({ tipo: 'movendo', movendo: m }); }
        }, 50);
      }

      const rvfc = rvfcDe(video);
      let ultimo = -1;
      const enviar = () => {
        if (parar) return;
        // Sem requestVideoFrameCallback, o mesmo quadro não vai duas vezes.
        if (video.readyState >= 2 && video.videoWidth && (rvfc !== undefined || video.currentTime !== ultimo)) {
          ultimo = video.currentTime;
          try {
            const quadro = new VideoFrame(video);
            worker.postMessage({ tipo: 'quadro', quadro, movendo: mov?.movendo() ?? false }, [quadro]);
          } catch { /* quadro ainda não pronto */ }
        }
        if (rvfc) rvfc(enviar); else timer = setTimeout(enviar, 33);
      };
      if (!mandouTrilha) enviar();
    },
    estatistica: () => est,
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
async function leitorNaPagina(): Promise<Leitor | null> {
  const Ctor = nativoCtor();
  if (!Ctor) return null;
  try {
    const formatos = await Ctor.getSupportedFormats?.();
    if (formatos && !formatos.includes('qr_code')) return null;
    const leitores = await aquecer(Ctor);
    let motor: ReturnType<typeof iniciarMotor> | null = null;
    let fonte: ReturnType<typeof fonteVideo> | null = null;
    let mov: ReturnType<typeof vigiarMovimento> | null = null;
    const soltar = () => { motor?.parar(); fonte?.parar(); mov?.parar(); motor = null; fonte = null; mov = null; };
    return {
      nativo: true,
      iniciar(video, aoAchar, opts) {
        soltar();
        fonte = fonteVideo(video);
        mov = vigiarMovimento();
        const m = mov;
        motor = iniciarMotor(leitores, fonte, aoAchar, { ...opts, movendo: () => m.movendo() });
      },
      estatistica: () => motor?.estatistica() ?? null,
      fechar: soltar,
    };
  } catch {
    return null;
  }
}

async function leitorNativo(): Promise<Leitor | null> {
  if (!nativoCtor()) return null;
  const w = await leitorEmWorker();
  if (!w) return leitorNaPagina();
  let atual: Leitor = w;
  let fechado = false;
  return {
    nativo: true,
    iniciar(video, aoAchar, opts) {
      w.aoCair(async () => {
        w.fechar();
        const p = await leitorNaPagina();
        if (!p) return;
        if (fechado) { p.fechar(); return; }
        atual = p;
        p.iniciar(video, aoAchar, opts);
      });
      w.iniciar(video, aoAchar, opts);
    },
    estatistica: () => atual.estatistica(),
    fechar() { fechado = true; atual.fechar(); },
  };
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
      const rvfc = rvfcDe(video);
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
      clearInterval(timer);
      worker.terminate();
      for (const r of espera.values()) r(null);
      espera.clear();
    },
  };
}

export async function criarLeitor(): Promise<Leitor | null> {
  return (await leitorNativo()) ?? leitorWorker();
}
