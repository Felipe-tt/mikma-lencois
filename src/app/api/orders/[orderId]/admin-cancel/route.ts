import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { notifyOrderCancelled } from '@/lib/email/cancelledEmail';
import { releaseOrderPieces } from '@/lib/inventory/pieces.server';
import { revalidateOrderStock } from '@/lib/inventory/revalidateStock';
import { handleNfeOnOrderCancel } from '@/lib/nfe/service';
import { releaseCouponUse } from '@/lib/orders/couponUsage';
import { orderDoc } from '@/lib/orders/repository.server';
import { cancelOrderByStaff, type StaffCancelResult } from '@/lib/orders/staffCancel.server';
import { addTimeline } from '@/lib/orders/writeTimeline';
import { archiveOrderProduct } from '@/lib/payments/abacatepayApi';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { requireStaff, validateBody, limitPerMinute } from '@/lib/platform/security';
import { cancelPrePosting } from '@/lib/shipping/correiosPrePosting';
import { recordShippingCollected } from '@/lib/shipping/shippingLedger';
import { uberCancelDelivery } from '@/lib/shipping/uberDirect';

import { adminCancelSchema } from './schema';

export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();

  const staff = await requireStaff(req);
  if (staff instanceof NextResponse) return staff;
  const uid = staff.uid;

  const limited = await limitPerMinute(req, 'admin-cancel', uid, 20);
  if (limited) return limited;

  const parsedBody = await validateBody(req, adminCancelSchema);
  if (!parsedBody.ok) return parsedBody.response;
  const reason = (parsedBody.data.reason ?? '').trim() || 'Cancelado pelo lojista';

  const ref = orderDoc(orderId);
  const now = new Date().toISOString();

  // Transação: relê o status na hora de escrever. Antes era get() + batch,
  // e um pagamento confirmado pelo webhook no meio fazia o estoque ser
  // tratado como "só reservado" num pedido que já tinha debitado quantity.
  let result: StaffCancelResult;
  try {
    result = await cancelOrderByStaff(orderId, reason, now);
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message === 'NOT_FOUND') return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
    if (message === 'ALREADY_CANCELLED') {
      return NextResponse.json({ error: 'Pedido já está cancelado' }, { status: 400 });
    }
    if (message === 'DISPATCHING') {
      return NextResponse.json(
        { error: 'O pedido está sendo despachado pela Uber agora. Aguarde alguns segundos e tente de novo.' },
        { status: 409 },
      );
    }
    if (message === 'DELIVERED') {
      return NextResponse.json({ error: 'Não é possível cancelar pedido já entregue' }, { status: 400 });
    }
    throw err;
  }
  const {
    unpaidCouponCode,
    shippingToReverse,
    uberToCancel,
    prePostagemToCancel,
    cancelled,
    unpaidPayment,
    pecasDeVolta,
  } = result;

  revalidateOrderStock(cancelled?.items);
  if (pecasDeVolta) await releaseOrderPieces(orderId);
  await releaseCouponUse(unpaidCouponCode, cancelled?.userId);
  await archiveOrderProduct(unpaidPayment);

  // Pedido pago cancelado vira estorno integral, frete incluso: sai da caixa
  // de frete o que entrou na confirmação. Sem isso o saldo ficava inflado e
  // o frete grátis seguia ligado além do teto de prejuízo configurado.
  if (shippingToReverse > 0) {
    try {
      await recordShippingCollected(-shippingToReverse);
    } catch (err) {
      console.warn('[shipping-ledger] falha ao estornar frete do pedido %s:', orderId, err);
    }
  }

  // Melhor esforço: o pedido já está cancelado. Se a Uber recusar (motoboy
  // já entregou, corrida já encerrada...), fica registrado na timeline pra
  // o lojista resolver pelo app da Uber.
  let uberCancelFailed = false;
  if (uberToCancel) {
    const { id, sandbox } = uberToCancel;
    try {
      await uberCancelDelivery(id, 'other', reason.slice(0, 200), sandbox);
    } catch (err) {
      uberCancelFailed = true;
      console.error('[admin-cancel] uberCancelDelivery falhou:', err);
      await addTimeline(ref, {
        status: 'cancelled',
        at: new Date().toISOString(),
        note: 'Não foi possível cancelar a corrida na Uber automaticamente. Cancele pelo app da Uber.',
      }).catch(() => {});
    }
  }

  // Melhor esforço, como a Uber: se os Correios recusarem, fica na timeline.
  const pre = prePostagemToCancel;
  let prePostingCancelFailed = false;
  if (pre) {
    try {
      await cancelPrePosting(pre.id);
    } catch (err) {
      prePostingCancelFailed = true;
      console.error('[admin-cancel] cancelPrePostagem falhou:', err);
      await addTimeline(ref, {
        status: 'cancelled',
        at: new Date().toISOString(),
        note: `Não foi possível cancelar a etiqueta ${pre.codigoObjeto} nos Correios. Se a coleta passar, recuse o pacote.`,
      }).catch(() => {});
    }
  }

  const c = cancelled;
  // O motivo digitado no painel vai no e-mail (o painel diz que o cliente vê).
  if (c) {
    await notifyOrderCancelled(orderId, c, {
      refund: c.wasPaid || c.latePaid || c.refunded,
      refunded: c.refunded,
      byCustomer: c.byCustomer === true,
      ...(reason !== 'Cancelado pelo lojista' ? { reason } : {}),
      emTransito: c.emTransito === true,
    });
  }
  // Nota fiscal já autorizada: cancela (até 24h) ou avisa da devolução.
  if (c?.wasPaid) await handleNfeOnOrderCancel(orderId);

  return NextResponse.json({
    ok: true,
    ...(uberCancelFailed ? { uberCancelFailed: true } : {}),
    ...(prePostingCancelFailed ? { prePostagemCancelFailed: true } : {}),
  });
}
