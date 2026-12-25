/// <reference lib="webworker" />
import { aquecer, iniciarMotor, type Fonte, type NativoCtor } from './motor';
import type { Quadro } from './recorte';
import type { Perfil } from './aparelho';

/**
 * O motor de leitura (motor.ts) fora da página. A página só manda cada
 * quadro da câmera (VideoFrame, sem cópia) e recebe o que foi achado: o
 * recorte na GPU, o leitor e as contas não disputam tempo com o desenho
 * por cima da câmera nem com o resto do painel.
 *
 * Mensagens recebidas: `iniciar` ({ perfil }), `quadro` ({ quadro, movendo }), `pausar`, `parar`.
 * Enviadas: `pronto` ({ ok }), `achados`, `estatistica`, `baixar`, `focar`, `ampliar`.
 */
type Entrada =
  | { tipo: 'iniciar'; perfil?: Perfil }
  | { tipo: 'quadro'; quadro: VideoFrame; movendo: boolean }
  | { tipo: 'trilha'; quadros: ReadableStream<VideoFrame>; retrato: boolean }
  | { tipo: 'movendo'; movendo: boolean }
  | { tipo: 'pausar'; pausado: boolean }
  | { tipo: 'parar' };

const eu = self as unknown as DedicatedWorkerGlobalScope;

let atual: { q: Quadro; usos: number; trocado: boolean } | null = null;
let n = 0;
let movendo = false;
let acordar: Array<() => void> = [];
let motor: ReturnType<typeof iniciarMotor> | null = null;
let timerEst: ReturnType<typeof setInterval> | undefined;

function soltarSeLivre(a: { q: Quadro; usos: number; trocado: boolean }) {
  if (a.trocado && a.usos === 0) (a.q.img as VideoFrame).close();
}

const fonte: Fonte = {
  atual: () => atual?.q ?? null,
  esperar: () => new Promise<void>(r => acordar.push(r)),
  segurar(q) {
    const a = atual && atual.q === q ? atual : null;
    if (!a) return () => undefined;
    a.usos++;
    return () => {
      a.usos--;
      soltarSeLivre(a);
    };
  },
};

async function iniciar(perfil?: Perfil) {
  const Ctor = (self as unknown as { BarcodeDetector?: NativoCtor }).BarcodeDetector;
  try {
    if (!Ctor || typeof OffscreenCanvas === 'undefined') throw new Error('sem leitor');
    const formatos = await Ctor.getSupportedFormats?.();
    if (formatos && !formatos.includes('qr_code')) throw new Error('sem qr');
    const leitores = await aquecer(Ctor, perfil?.leitores);
    motor = iniciarMotor(
      leitores,
      fonte,
      achados => {
        if (achados.length) eu.postMessage({ tipo: 'achados', achados });
      },
      {
        perfil,
        movendo: () => movendo,
        baixar: () => eu.postMessage({ tipo: 'baixar' }),
        aoFocar: p => eu.postMessage({ tipo: 'focar', p }),
        aoAmpliar: p => eu.postMessage({ tipo: 'ampliar', p }),
      },
    );
    timerEst = setInterval(() => eu.postMessage({ tipo: 'estatistica', est: motor?.estatistica() }), 500);
    eu.postMessage({ tipo: 'pronto', ok: true });
  } catch {
    eu.postMessage({ tipo: 'pronto', ok: false });
  }
}

function chegou(quadro: VideoFrame) {
  if (atual) {
    atual.trocado = true;
    soltarSeLivre(atual);
  }
  atual = { q: { img: quadro, w: quadro.displayWidth, h: quadro.displayHeight, n: ++n }, usos: 0, trocado: false };
  const a = acordar;
  acordar = [];
  for (const f of a) f();
}

let lendoTrilha: ReadableStreamDefaultReader<VideoFrame> | null = null;

/**
 * Os quadros direto da câmera (MediaStreamTrackProcessor), sem passar pela
 * página: a tela não gasta nada por quadro e o vídeo corre solto. Quadro
 * deitado quando a tela está em pé (o aparelho não girou): devolve para a
 * página mandar do jeito antigo.
 */
async function lerTrilha(quadros: ReadableStream<VideoFrame>, retrato: boolean) {
  const r = quadros.getReader();
  lendoTrilha = r;
  let primeiro = true;
  try {
    for (;;) {
      const { value, done } = await r.read();
      if (done || !value) break;
      if (lendoTrilha !== r) {
        value.close();
        break;
      }
      if (primeiro) {
        primeiro = false;
        const giro = (value as VideoFrame & { rotation?: number }).rotation ?? 0;
        if (giro !== 0 || value.displayHeight > value.displayWidth !== retrato) {
          value.close();
          eu.postMessage({ tipo: 'semTrilha' });
          break;
        }
      }
      chegou(value);
    }
  } catch {
    eu.postMessage({ tipo: 'semTrilha' });
  } finally {
    r.cancel().catch(() => undefined);
    if (lendoTrilha === r) lendoTrilha = null;
  }
}

eu.onmessage = (e: MessageEvent<Entrada>) => {
  const m = e.data;
  if (m.tipo === 'iniciar') {
    void iniciar(m.perfil);
    return;
  }
  if (m.tipo === 'pausar') {
    motor?.pausar(m.pausado);
    return;
  }
  if (m.tipo === 'quadro') {
    movendo = m.movendo;
    chegou(m.quadro);
    return;
  }
  if (m.tipo === 'movendo') {
    movendo = m.movendo;
    return;
  }
  if (m.tipo === 'trilha') {
    void lerTrilha(m.quadros, m.retrato);
    return;
  }
  if (m.tipo === 'parar') {
    lendoTrilha = null;
    motor?.parar();
    motor = null;
    clearInterval(timerEst);
    if (atual) {
      atual.trocado = true;
      soltarSeLivre(atual);
      atual = null;
    }
    for (const f of acordar) f();
    acordar = [];
  }
};
