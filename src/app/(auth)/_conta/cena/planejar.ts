import type { Pedido } from './contas.worker';
import { pontear, type Desenho } from './pontos';
import { dobrar, type Pano, type Relevo } from './relevo';

/**
 * Pede as contas pesadas (pontos do bordado, dobras do lençol) ao worker, que
 * trabalha enquanto a pessoa digita. Onde o worker não abre, elas vão em
 * fatias curtas, devolvendo a vez ao navegador entre uma e outra.
 */
const FATIA_MS = 6;

let operario: Worker | null | undefined;
let serie = 0;
const fila = new Map<number, { aqui: () => Promise<unknown>; pronto: (feito: unknown) => void }>();

async function emFatias<T>(conta: Generator<undefined, T>) {
  let t = performance.now();
  for (;;) {
    const r = conta.next();
    if (r.done) return r.value;
    if (performance.now() - t > FATIA_MS) {
      await new Promise(ok => setTimeout(ok));
      t = performance.now();
    }
  }
}

function abrir() {
  if (operario !== undefined) return operario;
  try {
    operario = new Worker(new URL('./contas.worker.ts', import.meta.url), { type: 'module' });
    operario.onmessage = (e: MessageEvent<{ id: number; feito: unknown }>) => {
      fila.get(e.data.id)?.pronto(e.data.feito);
      fila.delete(e.data.id);
    };
    // Não abriu (rede, navegador antigo): o que estava na fila vai em fatias.
    operario.onerror = () => {
      operario?.terminate();
      operario = null;
      for (const { aqui, pronto } of fila.values()) void aqui().then(pronto);
      fila.clear();
    };
  } catch {
    operario = null;
  }
  return operario;
}

function pedir<T>(pedido: Pedido, conta: () => Generator<undefined, T>): Promise<T> {
  const w = abrir();
  if (!w) return emFatias(conta());
  return new Promise(ok => {
    const id = ++serie;
    fila.set(id, { aqui: () => emFatias(conta()), pronto: feito => ok(feito as T) });
    // Copiado, não transferido: se o worker falhar, o pedido ainda serve.
    w.postMessage({ id, pedido });
  });
}

export const planejar = (desenho: Desenho): Promise<Float32Array> => pedir({ desenho }, () => pontear(desenho));
export const estender = (pano: Pano): Promise<Relevo> => pedir({ pano }, () => dobrar(pano));
