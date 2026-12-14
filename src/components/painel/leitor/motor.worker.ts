/// <reference lib="webworker" />
import { aquecer, iniciarMotor, type Fonte, type NativoCtor } from './motor';
import type { Quadro } from './recorte';

/**
 * O motor de leitura (motor.ts) fora da página. A página só manda cada
 * quadro da câmera (VideoFrame, sem cópia) e recebe o que foi achado: o
 * recorte na GPU, o leitor e as contas não disputam tempo com o desenho
 * por cima da câmera nem com o resto do painel.
 *
 * Mensagens recebidas: `iniciar`, `quadro` ({ quadro, movendo }), `parar`.
 * Enviadas: `pronto` ({ ok }), `achados`, `estatistica`, `baixar`, `focar`, `ampliar`.
 */
type Entrada =
  | { tipo: 'iniciar' }
  | { tipo: 'quadro'; quadro: VideoFrame; movendo: boolean }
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
    return () => { a.usos--; soltarSeLivre(a); };
  },
};

async function iniciar() {
  const Ctor = (self as unknown as { BarcodeDetector?: NativoCtor }).BarcodeDetector;
  try {
    if (!Ctor || typeof OffscreenCanvas === 'undefined') throw new Error('sem leitor');
    const formatos = await Ctor.getSupportedFormats?.();
    if (formatos && !formatos.includes('qr_code')) throw new Error('sem qr');
    const leitores = await aquecer(Ctor);
    motor = iniciarMotor(leitores, fonte, achados => { if (achados.length) eu.postMessage({ tipo: 'achados', achados }); }, {
      movendo: () => movendo,
      baixar: () => eu.postMessage({ tipo: 'baixar' }),
      aoFocar: p => eu.postMessage({ tipo: 'focar', p }),
      aoAmpliar: p => eu.postMessage({ tipo: 'ampliar', p }),
    });
    timerEst = setInterval(() => eu.postMessage({ tipo: 'estatistica', est: motor?.estatistica() }), 500);
    eu.postMessage({ tipo: 'pronto', ok: true });
  } catch {
    eu.postMessage({ tipo: 'pronto', ok: false });
  }
}

eu.onmessage = (e: MessageEvent<Entrada>) => {
  const m = e.data;
  if (m.tipo === 'iniciar') { void iniciar(); return; }
  if (m.tipo === 'quadro') {
    movendo = m.movendo;
    if (atual) { atual.trocado = true; soltarSeLivre(atual); }
    atual = { q: { img: m.quadro, w: m.quadro.displayWidth, h: m.quadro.displayHeight, n: ++n }, usos: 0, trocado: false };
    const a = acordar;
    acordar = [];
    for (const f of a) f();
    return;
  }
  if (m.tipo === 'parar') {
    motor?.parar();
    motor = null;
    clearInterval(timerEst);
    if (atual) { atual.trocado = true; soltarSeLivre(atual); atual = null; }
    for (const f of acordar) f();
    acordar = [];
  }
};
