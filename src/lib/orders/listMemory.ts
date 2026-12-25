import type { Order } from '@/types';

/**
 * "Meus pedidos" lembra onde a pessoa estava. Voltar de um pedido pelo
 * "Meus pedidos" do topo da página dele abria a lista lá no começo, e quem
 * estava no décimo pedido rolava tudo de novo (o Voltar do navegador já
 * voltava no lugar). Agora os dois voltam na mesma rolagem, com a lista do
 * tamanho que estava (mesmo depois de "Ver pedidos mais antigos").
 *
 * Só vale voltando do pedido: entrando em "Meus pedidos" por outro caminho,
 * a lista abre do começo, como sempre.
 */
interface Memory {
  uid: string;
  orders: Order[];
  pageSize: number;
  y: number;
}

let memory: Memory | null = null;
let onDetail = false;
let leftDetailAt = 0;

/** Ao abrir um pedido pela lista. */
export function rememberOrdersList(m: Memory) {
  memory = m;
}

/**
 * Página do pedido aberta (true) ou fechada (false). A lista nova é
 * montada antes de a página do pedido sair, por isso conta as duas coisas.
 */
export function markOrderDetail(open: boolean) {
  onDetail = open;
  if (!open) leftDetailAt = Date.now();
}

/** A lista guardada, se a pessoa está voltando do pedido agora. Não apaga. */
export function peekOrdersList(uid: string | undefined, now = Date.now()): Memory | null {
  if (!memory || !uid || memory.uid !== uid) return null;
  return onDetail || now - leftDetailAt < 2000 ? memory : null;
}

export function forgetOrdersList() {
  memory = null;
}
