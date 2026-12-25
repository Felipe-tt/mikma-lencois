import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { notifyOrderCancelled } from '@/lib/email/cancelledEmail';
import { revalidarEstoqueDoPedido } from '@/lib/inventory/revalidarEstoque';
import { releaseCouponUse } from '@/lib/orders/couponUsage';
import { cancelOrderByCustomer } from '@/lib/orders/repository.server';
import { archiveOrderProduct } from '@/lib/payments/abacatepayApi';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireTrustedUser, tooManyRequests } from '@/lib/platform/security';

export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  const decoded = await requireTrustedUser(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;

  if (!(await rateLimit(`cancel:${uid}`, 10, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(`cancel:${uid}`));
  }

  // Transação: lê e escreve o status atomicamente (ver cancelOrderByCustomer).
  let order: FirebaseFirestore.DocumentData;
  try {
    order = await cancelOrderByCustomer(orderId, uid);
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message === 'NOT_FOUND') return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
    if (message === 'FORBIDDEN') return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });
    if (message === 'NOT_CANCELLABLE') {
      return NextResponse.json({ error: 'Só é possível cancelar pedidos aguardando pagamento' }, { status: 400 });
    }
    throw err;
  }

  if (order.status === 'pending_payment') revalidarEstoqueDoPedido(order.items);
  // Pedido nunca pago: devolve o uso do cupom.
  await releaseCouponUse(order.couponCode as string | undefined, order.userId as string | undefined);
  await archiveOrderProduct(order.payment);

  // Comprovante do cancelamento (só pedidos não pagos chegam aqui: sem reembolso).
  await notifyOrderCancelled(orderId, order, { refund: false, byCustomer: true });

  return NextResponse.json({ ok: true });
}
