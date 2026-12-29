import { pontear, type Desenho } from './pontos';

/**
 * Planeja os pontos fora da tela principal: o worker faz as contas enquanto
 * a pessoa digita. Onde o worker não abre, as contas vão em fatias curtas,
 * devolvendo a vez ao navegador entre uma e outra.
 */
const FATIA_MS = 6;

let operario: Worker | null | undefined;
let serie = 0;
const pedidos = new Map<number, { desenho: Desenho; pronto: (p: Float32Array) => void }>();

async function emFatias(desenho: Desenho) {
  const conta = pontear(desenho);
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
    operario = new Worker(new URL('./pontos.worker.ts', import.meta.url), { type: 'module' });
    operario.onmessage = (e: MessageEvent<{ id: number; pontos: Float32Array }>) => {
      pedidos.get(e.data.id)?.pronto(e.data.pontos);
      pedidos.delete(e.data.id);
    };
    // Não abriu (rede, navegador antigo): o que estava na fila vai em fatias.
    operario.onerror = () => {
      operario?.terminate();
      operario = null;
      for (const { desenho, pronto } of pedidos.values()) void emFatias(desenho).then(pronto);
      pedidos.clear();
    };
  } catch {
    operario = null;
  }
  return operario;
}

export function planejar(desenho: Desenho): Promise<Float32Array> {
  const w = abrir();
  if (!w) return emFatias(desenho);
  return new Promise(pronto => {
    const id = ++serie;
    pedidos.set(id, { desenho, pronto });
    // Copiado, não transferido: se o worker falhar, o desenho ainda serve.
    w.postMessage({ id, desenho });
  });
}
