import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { CPF_KEY_PREFIX, customerCouponKeys } from '@/lib/orders/couponUsage';
import { MAX_PENDING_ORDERS_PER_USER } from '@/lib/orders/pendingLimit';
import { isSameOrderRequest } from '@/lib/orders/sameOrder';

/**
 * Pedido do mesmo cliente e meio de pagamento criado nos últimos 2 minutos
 * e ainda aguardando pagamento: duplo clique ou duas abas. Sem isso, cada
 * clique criava um pedido e reservava o estoque do mesmo carrinho até o
 * cron de expiração rodar. Quem chama confere se o valor é o mesmo.
 */
export async function recentPendingOrder(uid: string, method: 'pix' | 'card', minutes = 2) {
  const snap = await adminDb
    .collection('orders')
    .where('userId', '==', uid)
    .where('status', '==', 'pending_payment')
    .where('payment.method', '==', method)
    .orderBy('createdAt', 'desc')
    .limit(1)
    .get();
  const doc = snap.docs[0];
  const recentCutoff = new Date(Date.now() - minutes * 60 * 1000).toISOString();
  return doc && doc.data().createdAt > recentCutoff ? { id: doc.id, data: doc.data() } : null;
}

/** Marca do pedido pago com cartão no site; `attemptId` acha o pedido daquele toque. */
export const onSiteFields = (onSite: boolean, attemptId?: string) =>
  onSite ? { onSite: true, ...(attemptId ? { attemptId } : {}) } : {};

/** O que a tela recebe quando a compra já tem pedido: abre ele, sem cobrar. */
interface CardOrderAnswer {
  orderId: string;
  status: 'paid' | 'pending';
}

const PAID_STATUSES = new Set(['paid', 'preparing', 'shipped', 'delivered']);

/**
 * Pedido daquele toque em Pagar. A resposta da cobrança pode se perder no
 * caminho (sinal do celular): a tela repete com o mesmo `attemptId` e recebe o
 * pedido que já existe. Recusado, o pedido foi desfeito e nada é achado.
 */
export async function orderOfAttempt(uid: string, attemptId: string | undefined): Promise<CardOrderAnswer | null> {
  if (!attemptId) return null;
  const snap = await adminDb
    .collection('orders')
    .where('userId', '==', uid)
    .where('payment.attemptId', '==', attemptId)
    .limit(1)
    .get();
  const doc = snap.docs[0];
  return doc ? { orderId: doc.id, status: PAID_STATUSES.has(doc.data().status) ? 'paid' : 'pending' } : null;
}

/**
 * O mesmo para quem recarregou a página ou está em outra aba (sem o id do
 * toque): a mesma compra no cartão aguardando resposta há pouco. O total e o
 * cupom não contam: trocar as parcelas muda o valor, e o pedido em curso já
 * gastou o uso do cupom.
 */
export async function openCardOrder(
  uid: string,
  onSite: boolean,
  request: Omit<Parameters<typeof isSameOrderRequest>[1], 'totalCents' | 'couponCode'>,
): Promise<CardOrderAnswer | null> {
  if (!onSite) return null;
  const open = await recentPendingOrder(uid, 'card', 10);
  if (!open?.data.payment?.onSite) return null;
  const { totalCents, couponCode = null } = open.data;
  return isSameOrderRequest(open.data, { ...request, totalCents, couponCode })
    ? { orderId: open.id, status: 'pending' }
    : null;
}

/**
 * Teto de pedidos aguardando pagamento por cliente. Cada um reserva estoque
 * até pagar ou expirar (48h): sem teto, uma conta segura o estoque inteiro
 * da loja sem pagar. Cliente real tem 1, no máximo 2.
 */
export async function pendingLimitResponse(uid: string): Promise<NextResponse | null> {
  const pendingSnap = await adminDb
    .collection('orders')
    .where('userId', '==', uid)
    .where('status', '==', 'pending_payment')
    .limit(MAX_PENDING_ORDERS_PER_USER)
    .get();
  return pendingSnap.size >= MAX_PENDING_ORDERS_PER_USER
    ? NextResponse.json(
        { error: 'Você já tem pedidos aguardando pagamento. Conclua ou cancele um deles para criar outro.' },
        { status: 409 },
      )
    : null;
}

/**
 * HMAC do CPF do perfil para gravar no pedido (ORDER_CPF_FIELD): a compra
 * continua achada pelo CPF na checagem de primeira compra mesmo se o
 * perfil sumir (conta excluída, convidado juntado a outra conta). Reusa a
 * chave cpf_ do cupom quando já veio; sem CPF ou sem chave de PII, nada.
 */
export async function orderCpfHash(uid: string, couponKeys: string[] = []): Promise<string | null> {
  const keys = couponKeys.length ? couponKeys : await customerCouponKeys(uid);
  const key = keys.find(k => k.startsWith(CPF_KEY_PREFIX) && k.length > CPF_KEY_PREFIX.length);
  return key ? key.slice(CPF_KEY_PREFIX.length) : null;
}
