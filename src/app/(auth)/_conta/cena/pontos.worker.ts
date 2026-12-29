import { pontear, type Desenho } from './pontos';

/** Faz as contas do bordado fora da tela principal (ver planejar.ts). */
const eu = self as unknown as {
  onmessage: ((e: MessageEvent<{ id: number; desenho: Desenho }>) => void) | null;
  postMessage: (m: unknown, transferir: Transferable[]) => void;
};

eu.onmessage = e => {
  const conta = pontear(e.data.desenho);
  let r = conta.next();
  while (!r.done) r = conta.next();
  eu.postMessage({ id: e.data.id, pontos: r.value }, [r.value.buffer as ArrayBuffer]);
};
