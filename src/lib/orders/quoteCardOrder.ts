import { NextResponse } from 'next/server';

import { revalidateOrderStock } from '@/lib/inventory/revalidateStock';
import { releaseCouponUse } from '@/lib/orders/couponUsage';
import { openCardOrder, PAID_STATUSES, recentPendingOrder } from '@/lib/orders/pendingOrders';
import type { quoteOrder } from '@/lib/orders/placeOrder';
import { cancelOrderByCustomer, getOrderSnap } from '@/lib/orders/repository.server';
import { isSameOrderRequest } from '@/lib/orders/sameOrder';
import { syncOrderPayment } from '@/lib/orders/syncPayment';

type SameOrder = Parameters<typeof openCardOrder>[2];
type Settled = { kind: 'none' } | { kind: 'freed' } | { kind: 'paid'; orderId: string } | { kind: 'unknown' };

/**
 * A pessoa gerou o PIX desta mesma compra e decidiu pagar no cartão. Se o PIX
 * já foi pago, o pedido dele vale e nada é cobrado. Se não, sai do caminho:
 * antes ele segurava a última peça e o cupom de uso único da própria pessoa, e
 * um PIX pago com o aviso atrasado virava duas cobranças. Sem conseguir
 * conferir, não cobra.
 */
async function settleOpenPix(uid: string, request: SameOrder): Promise<Settled> {
  const open = await recentPendingOrder(uid, 'pix', 48 * 60);
  if (!open) return { kind: 'none' };
  const { totalCents, couponCode = null } = open.data;
  if (!isSameOrderRequest(open.data, { ...request, totalCents, couponCode })) return { kind: 'none' };
  const result = await syncOrderPayment(open.id);
  if (result === 'paid') return { kind: 'paid', orderId: open.id };
  if (result === 'error') return { kind: 'unknown' };
  // Vencido também passa por aqui: o vencimento solta a peça, mas não o cupom.
  try {
    const order = await cancelOrderByCustomer(open.id, uid, 'Cliente trocou o PIX pelo cartão');
    revalidateOrderStock(order.items);
    await releaseCouponUse(order.couponCode as string | undefined, uid);
    return { kind: 'freed' };
  } catch {
    // Mudou entre a consulta e o cancelamento: se foi pago, vale o pedido do PIX.
    const now = (await getOrderSnap(open.id)).data()?.status as string | undefined;
    return now && PAID_STATUSES.has(now) ? { kind: 'paid', orderId: open.id } : { kind: 'unknown' };
  }
}

/**
 * Cotação do pedido no cartão do site, já resolvido o que a pessoa tem em
 * aberto desta mesma compra. Devolve a resposta pronta quando não é para cobrar.
 */
export async function quoteCardOrder(
  uid: string,
  onSite: boolean,
  address: SameOrder['address'],
  seen: { pixDropped: boolean },
  getQuote: () => ReturnType<typeof quoteOrder>,
): ReturnType<typeof quoteOrder> {
  const quote = await getQuote();
  if (quote instanceof NextResponse || !onSite) return quote;
  const request = {
    items: quote.cart.verifiedItems,
    address,
    carrier: quote.shippingChoice.matchedShipping.carrier,
  };
  const card = await openCardOrder(uid, onSite, request);
  if (card) return NextResponse.json(card);
  const pix = await settleOpenPix(uid, request);
  if (pix.kind === 'paid') return NextResponse.json({ orderId: pix.orderId, status: 'paid' });
  if (pix.kind === 'unknown') {
    return NextResponse.json(
      {
        error: 'Não deu para conferir se o PIX desta compra já foi pago. Nada foi cobrado no cartão: tente de novo.',
        code: 'PIX_UNKNOWN',
      },
      { status: 409 },
    );
  }
  // A peça e o cupom voltaram: o valor é calculado de novo.
  if (pix.kind !== 'freed') return quote;
  seen.pixDropped = true;
  return getQuote();
}

/** O cartão não passou e o PIX já foi cancelado: quem copiou aquele código precisa saber. */
export async function warnPixDropped(res: NextResponse): Promise<NextResponse> {
  const body = (await res.json()) as { error?: string };
  const error = `${body.error ?? ''} O PIX que você gerou antes não vale mais: não pague aquele código.`.trim();
  return NextResponse.json({ ...body, error }, { status: res.status });
}
