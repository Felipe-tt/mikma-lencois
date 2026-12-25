import { collection, getDocs, limit, orderBy, query, Timestamp, where } from 'firebase/firestore';

import { db } from '@/lib/firebase/db';
import { ehTeste, msDaVenda, STATUS_PAGOS } from '@/lib/orders/relatorio';
import { diaBr } from '@/lib/utils/format';
import type { Order } from '@/types';

const pagos = [...STATUS_PAGOS];
const comId = (d: { id: string; data: () => object }) => ({ id: d.id, ...d.data() }) as Order;

/**
 * Pedidos pagos entre `inicio` e `fim` (ISO UTC, `fim` exclusivo), do mais
 * novo para o mais antigo, sem pedido de teste. Para Relatórios e Início.
 *
 * Venda conta pelo dia do PAGAMENTO (payment.paidAt, Timestamp). Os dois
 * limites no mesmo campo da ordenação usam o índice que já existe.
 */
export async function buscarPedidosPagos(inicio: string, fim?: string): Promise<Order[]> {
  const [porPagamento, antigos] = await Promise.all([
    getDocs(
      query(
        collection(db, 'orders'),
        where('status', 'in', pagos),
        where('payment.paidAt', '>=', Timestamp.fromDate(new Date(inicio))),
        ...(fim ? [where('payment.paidAt', '<', Timestamp.fromDate(new Date(fim)))] : []),
        orderBy('payment.paidAt', 'desc'),
      ),
    ),
    // Pedido pago sem paidAt (não deveria existir) fica de fora da
    // consulta acima: entra pelo createdAt.
    getDocs(
      query(
        collection(db, 'orders'),
        where('status', 'in', pagos),
        where('createdAt', '>=', inicio),
        ...(fim ? [where('createdAt', '<', fim)] : []),
        orderBy('createdAt', 'desc'),
      ),
    ),
  ]);
  const semPagamento = antigos.docs.filter(d => !(d.get('payment') as { paidAt?: unknown } | undefined)?.paidAt);
  return [...porPagamento.docs, ...semPagamento]
    .map(comId)
    .filter(o => !ehTeste(o))
    .sort((a, b) => msDaVenda(b) - msDaVenda(a));
}

/**
 * Últimos pedidos pagos (poucos documentos), para achar a venda mais
 * recente fora do período na tela. Mesmo índice da consulta acima.
 */
export async function buscarUltimosPagos(quantos = 5): Promise<Order[]> {
  const snap = await getDocs(
    query(collection(db, 'orders'), where('status', 'in', pagos), orderBy('payment.paidAt', 'desc'), limit(quantos)),
  );
  return snap.docs.map(comId).filter(o => !ehTeste(o));
}

/**
 * Mês do primeiro pagamento da loja (AAAA-MM, Brasília), para o Início não
 * voltar a meses sem nada. Só ordena por payment.paidAt: o índice simples
 * do campo basta (status junto pediria um índice novo, no sentido
 * crescente). Um pedido pago e depois cancelado também marca o começo.
 */
export async function buscarMesDoPrimeiroPagamento(): Promise<string | null> {
  const snap = await getDocs(query(collection(db, 'orders'), orderBy('payment.paidAt', 'asc'), limit(1)));
  return snap.docs[0] ? diaBr(new Date(msDaVenda(comId(snap.docs[0])))).slice(0, 7) : null;
}
