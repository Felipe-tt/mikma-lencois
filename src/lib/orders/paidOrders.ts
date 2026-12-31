import { collection, getDocsFromServer, limit, orderBy, query, Timestamp, where } from 'firebase/firestore';

import { db } from '@/lib/firebase/db';
import { isTest, saleMs, PAID_STATUSES } from '@/lib/orders/report';
import { dayBr } from '@/lib/utils/format';
import type { Order } from '@/types';

// Sempre do servidor: sem internet, getDocs somava só os pedidos guardados no
// aparelho, e o total menor (e a planilha) saía como se fosse o certo.
const paid = [...PAID_STATUSES];
const withId = (d: { id: string; data: () => object }) => ({ id: d.id, ...d.data() }) as Order;

/**
 * Pedidos pagos entre `inicio` e `fim` (ISO UTC, `fim` exclusivo), do mais
 * novo para o mais antigo, sem pedido de teste. Para Relatórios e Início.
 *
 * Venda conta pelo dia do PAGAMENTO (payment.paidAt, Timestamp). Os dois
 * limites no mesmo campo da ordenação usam o índice que já existe.
 */
export async function fetchPaidOrders(start: string, end?: string): Promise<Order[]> {
  const [byPayment, legacy] = await Promise.all([
    getDocsFromServer(
      query(
        collection(db, 'orders'),
        where('status', 'in', paid),
        where('payment.paidAt', '>=', Timestamp.fromDate(new Date(start))),
        ...(end ? [where('payment.paidAt', '<', Timestamp.fromDate(new Date(end)))] : []),
        orderBy('payment.paidAt', 'desc'),
      ),
    ),
    // Pedido pago sem paidAt (não deveria existir) fica de fora da
    // consulta acima: entra pelo createdAt.
    getDocsFromServer(
      query(
        collection(db, 'orders'),
        where('status', 'in', paid),
        where('createdAt', '>=', start),
        ...(end ? [where('createdAt', '<', end)] : []),
        orderBy('createdAt', 'desc'),
      ),
    ),
  ]);
  const noPayment = legacy.docs.filter(d => !(d.get('payment') as { paidAt?: unknown } | undefined)?.paidAt);
  return [...byPayment.docs, ...noPayment]
    .map(withId)
    .filter(o => !isTest(o))
    .sort((a, b) => saleMs(b) - saleMs(a));
}

/**
 * Últimos pedidos pagos (poucos documentos), para achar a venda mais
 * recente fora do período na tela. Mesmo índice da consulta acima.
 */
export async function fetchLatestPaid(count = 5): Promise<Order[]> {
  const snap = await getDocsFromServer(
    query(collection(db, 'orders'), where('status', 'in', paid), orderBy('payment.paidAt', 'desc'), limit(count)),
  );
  return snap.docs.map(withId).filter(o => !isTest(o));
}

/**
 * Mês do primeiro pagamento da loja (AAAA-MM, Brasília), para o Início não
 * voltar a meses sem nada. Só ordena por payment.paidAt: o índice simples
 * do campo basta (status junto pediria um índice novo, no sentido
 * crescente). Um pedido pago e depois cancelado também marca o começo.
 */
export async function fetchFirstPaymentMonth(): Promise<string | null> {
  const snap = await getDocsFromServer(query(collection(db, 'orders'), orderBy('payment.paidAt', 'asc'), limit(1)));
  return snap.docs[0] ? dayBr(new Date(saleMs(withId(snap.docs[0])))).slice(0, 7) : null;
}
