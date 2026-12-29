import { pontear, type Desenho } from './pontos';
import { dobrar, type Pano } from './relevo';

/** Faz as contas do bordado e das dobras fora da tela principal (ver planejar.ts). */
export type Pedido = { desenho: Desenho } | { pano: Pano };

const eu = self as unknown as {
  onmessage: ((e: MessageEvent<{ id: number; pedido: Pedido }>) => void) | null;
  postMessage: (m: unknown) => void;
};

function ateOFim<T>(conta: Generator<undefined, T>) {
  let r = conta.next();
  while (!r.done) r = conta.next();
  return r.value;
}

eu.onmessage = ({ data: { id, pedido } }) => {
  eu.postMessage({ id, feito: ateOFim<unknown>('pano' in pedido ? dobrar(pedido.pano) : pontear(pedido.desenho)) });
};
