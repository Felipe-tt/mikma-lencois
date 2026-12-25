/// <reference lib="webworker" />
import type { DeviceProfile } from './aparelho';
import { warmUp, startEngine, type FrameSource, type NativeCtor } from './motor';
import type { Frame } from './recorte';

/**
 * O motor de leitura (motor.ts) fora da página. A página só manda cada
 * quadro da câmera (VideoFrame, sem cópia) e recebe o que foi achado: o
 * recorte na GPU, o leitor e as contas não disputam tempo com o desenho
 * por cima da câmera nem com o resto do painel.
 *
 * Mensagens recebidas: `iniciar` ({ perfil }), `quadro` ({ quadro, movendo }), `pausar`, `parar`.
 * Enviadas: `pronto` ({ ok }), `achados`, `estatistica`, `baixar`, `focar`, `ampliar`.
 */
type Incoming =
  | { tipo: 'iniciar'; perfil?: DeviceProfile }
  | { tipo: 'quadro'; quadro: VideoFrame; movendo: boolean }
  | { tipo: 'trilha'; quadros: ReadableStream<VideoFrame>; retrato: boolean }
  | { tipo: 'movendo'; movendo: boolean }
  | { tipo: 'pausar'; pausado: boolean }
  | { tipo: 'parar' };

const scope = self as unknown as DedicatedWorkerGlobalScope;

let current: { q: Frame; usos: number; trocado: boolean } | null = null;
let n = 0;
let moving = false;
let wake: Array<() => void> = [];
let engine: ReturnType<typeof startEngine> | null = null;
let timerEst: ReturnType<typeof setInterval> | undefined;

function releaseIfFree(a: { q: Frame; usos: number; trocado: boolean }) {
  if (a.trocado && a.usos === 0) (a.q.img as VideoFrame).close();
}

const source: FrameSource = {
  atual: () => current?.q ?? null,
  esperar: () => new Promise<void>(r => wake.push(r)),
  segurar(q) {
    const a = current && current.q === q ? current : null;
    if (!a) return () => undefined;
    a.usos++;
    return () => {
      a.usos--;
      releaseIfFree(a);
    };
  },
};

async function start(profile?: DeviceProfile) {
  const Ctor = (self as unknown as { BarcodeDetector?: NativeCtor }).BarcodeDetector;
  try {
    if (!Ctor || typeof OffscreenCanvas === 'undefined') throw new Error('sem leitor');
    const formats = await Ctor.getSupportedFormats?.();
    if (formats && !formats.includes('qr_code')) throw new Error('sem qr');
    const detectors = await warmUp(Ctor, profile?.leitores);
    engine = startEngine(
      detectors,
      source,
      found => {
        if (found.length) scope.postMessage({ tipo: 'achados', achados: found });
      },
      {
        perfil: profile,
        movendo: () => moving,
        baixar: () => scope.postMessage({ tipo: 'baixar' }),
        aoFocar: p => scope.postMessage({ tipo: 'focar', p }),
        aoAmpliar: p => scope.postMessage({ tipo: 'ampliar', p }),
      },
    );
    timerEst = setInterval(() => scope.postMessage({ tipo: 'estatistica', est: engine?.estatistica() }), 500);
    scope.postMessage({ tipo: 'pronto', ok: true });
  } catch {
    scope.postMessage({ tipo: 'pronto', ok: false });
  }
}

function arrived(frame: VideoFrame) {
  if (current) {
    current.trocado = true;
    releaseIfFree(current);
  }
  current = { q: { img: frame, w: frame.displayWidth, h: frame.displayHeight, n: ++n }, usos: 0, trocado: false };
  const a = wake;
  wake = [];
  for (const f of a) f();
}

let trackReader: ReadableStreamDefaultReader<VideoFrame> | null = null;

/**
 * Os quadros direto da câmera (MediaStreamTrackProcessor), sem passar pela
 * página: a tela não gasta nada por quadro e o vídeo corre solto. Quadro
 * deitado quando a tela está em pé (o aparelho não girou): devolve para a
 * página mandar do jeito antigo.
 */
async function readTrack(frameStream: ReadableStream<VideoFrame>, portrait: boolean) {
  const r = frameStream.getReader();
  trackReader = r;
  let first = true;
  try {
    for (;;) {
      const { value, done } = await r.read();
      if (done || !value) break;
      if (trackReader !== r) {
        value.close();
        break;
      }
      if (first) {
        first = false;
        const rotation = (value as VideoFrame & { rotation?: number }).rotation ?? 0;
        if (rotation !== 0 || value.displayHeight > value.displayWidth !== portrait) {
          value.close();
          scope.postMessage({ tipo: 'semTrilha' });
          break;
        }
      }
      arrived(value);
    }
  } catch {
    scope.postMessage({ tipo: 'semTrilha' });
  } finally {
    r.cancel().catch(() => undefined);
    if (trackReader === r) trackReader = null;
  }
}

scope.onmessage = (e: MessageEvent<Incoming>) => {
  const m = e.data;
  if (m.tipo === 'iniciar') {
    void start(m.perfil);
    return;
  }
  if (m.tipo === 'pausar') {
    engine?.pausar(m.pausado);
    return;
  }
  if (m.tipo === 'quadro') {
    moving = m.movendo;
    arrived(m.quadro);
    return;
  }
  if (m.tipo === 'movendo') {
    moving = m.movendo;
    return;
  }
  if (m.tipo === 'trilha') {
    void readTrack(m.quadros, m.retrato);
    return;
  }
  if (m.tipo === 'parar') {
    trackReader = null;
    engine?.parar();
    engine = null;
    clearInterval(timerEst);
    if (current) {
      current.trocado = true;
      releaseIfFree(current);
      current = null;
    }
    for (const f of wake) f();
    wake = [];
  }
};
