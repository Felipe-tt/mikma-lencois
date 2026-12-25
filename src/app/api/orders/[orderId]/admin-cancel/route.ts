import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { notifyOrderCancelled } from '@/lib/email/cancelledEmail';
import { adminDb } from '@/lib/firebase/admin';
import { orderStockLines } from '@/lib/inventory/orderStockLines';
import { liberarPecasDoPedido } from '@/lib/inventory/pecas.server';
import { revalidarEstoqueDoPedido } from '@/lib/inventory/revalidarEstoque';
import { orderStockLog } from '@/lib/inventory/stockHistory';
import { handleNfeOnOrderCancel } from '@/lib/nfe/service';
import { releaseCouponUse } from '@/lib/orders/couponUsage';
import { anotarTimeline, timelineNoPedido } from '@/lib/orders/gravarTimeline';
import { archiveOrderProduct } from '@/lib/payments/abacatepayApi';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { requireStaff, validateBody, limitPerMinute } from '@/lib/platform/security';
import { isManualDispatch, type CarrierKey } from '@/lib/shipping/carriers';
import { cancelPrePostagem } from '@/lib/shipping/correiosPrepostagem';
import { recordShippingCollected } from '@/lib/shipping/shippingLedger';
import { uberCancelDelivery } from '@/lib/shipping/uberDirect';

import { adminCancelSchema } from './schema';

// Statuses que ainda não tiveram o estoque debitado (só reservado)
const PENDING_STATUSES = new Set(['pending_payment']);
// Statuses sem reserva nem débito ativo (PIX expirou, reserva já liberada)
const NO_STOCK_STATUSES = new Set(['payment_expired']);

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

  const ref = adminDb.collection('orders').doc(orderId);
  const now = new Date().toISOString();

  // Transação: relê o status na hora de escrever. Antes era get() + batch,
  // e um pagamento confirmado pelo webhook no meio fazia o estoque ser
  // tratado como "só reservado" num pedido que já tinha debitado quantity.
  let unpaidCouponCode: string | undefined;
  // Frete já creditado na caixa de frete quando o pedido foi pago.
  let shippingToReverse = 0;
  let uberToCancel: { id: string; sandbox: boolean } | null = null;
  // Etiqueta dos Correios ainda não postada: cancela depois do commit, para
  // a coleta não vir buscar um pedido cancelado.
  let prePostagemToCancel: { id: string; codigoObjeto: string } | null = null;
  // Dados pro e-mail ao cliente, enviado só depois do commit.
  let cancelled: {
    userId?: string;
    items?: unknown;
    totalCents?: number;
    wasPaid: boolean;
    emTransito?: boolean;
    byCustomer?: boolean;
  } | null = null;
  // Produto da página de pagamento de um pedido nunca pago: arquiva depois.
  let unpaidPayment: unknown;
  // Peças devolvidas ao estoque agora: as bipadas no pacote voltam também.
  let pecasDeVolta = false;
  try {
    await adminDb.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error('NOT_FOUND');
      const order = snap.data()!;
      if (order.status === 'cancelled') throw new Error('ALREADY_CANCELLED');
      if (order.status === 'delivered') throw new Error('DELIVERED');
      // Motoboy sendo chamado agora: espera o despacho terminar pra não
      // cancelar no meio e deixar uma corrida órfã.
      const lockAt = (order.delivery as { dispatchLockAt?: number } | undefined)?.dispatchLockAt ?? 0;
      if (Date.now() - lockAt < 2 * 60_000) throw new Error('DISPATCHING');

      // pending_payment: só reservado, libera a reserva.
      // payment_expired: o webhook já liberou a reserva, não mexe no estoque
      //   (antes caía no ramo "pago" e SOMAVA quantity, inflando o estoque).
      // paid/preparing/shipped: quantity já foi debitado, devolve.
      // shipped pelos Correios/Jadlog: o pacote está na estrada, as peças não
      //   estão na loja. Devolver agora deixava vender o que ainda não voltou;
      //   o estoque volta quando a equipe marca a chegada (repor-estoque).
      const emTransito = order.status === 'shipped' && isManualDispatch((order.delivery?.carrier ?? '') as CarrierKey);
      const mode = PENDING_STATUSES.has(order.status)
        ? 'release'
        : NO_STOCK_STATUSES.has(order.status)
          ? 'none'
          : emTransito
            ? 'await_return'
            : 'restock';
      const paid = mode === 'restock' || mode === 'await_return';
      pecasDeVolta = mode === 'restock';

      // Corrida da Uber em andamento: cancela depois do commit. Sem isso o
      // motoboy seguia com o pacote de um pedido já cancelado e o estoque
      // já devolvido.
      const uberId = order.delivery?.uberDirectDeliveryId as string | undefined;
      uberToCancel =
        order.status === 'shipped' && uberId ? { id: uberId, sandbox: !!order.delivery?.uberSandbox } : null;

      const pre = (order.delivery as { prePostagem?: { id: string; codigoObjeto: string } } | undefined)?.prePostagem;
      prePostagemToCancel = pre && order.status !== 'shipped' ? { id: pre.id, codigoObjeto: pre.codigoObjeto } : null;

      // Cliente desistiu pelo site: o cancelamento é a pedido dele.
      const byCustomer = !!(order.cancelRequest as { at?: string } | undefined)?.at;
      const note = byCustomer && reason === 'Cancelado pelo lojista' ? 'Cancelado a pedido do cliente' : reason;
      cancelled = {
        userId: order.userId as string | undefined,
        items: order.items,
        totalCents: order.totalCents as number | undefined,
        wasPaid: paid,
        emTransito: order.status === 'shipped',
        byCustomer,
      };

      // Pedido que nunca foi pago devolve o uso do cupom (fora da transação).
      unpaidCouponCode = paid ? undefined : (order.couponCode as string | undefined);
      unpaidPayment = paid ? undefined : order.payment;
      shippingToReverse = paid ? ((order.shippingCents as number | undefined) ?? 0) : 0;

      const lines = mode === 'none' || mode === 'await_return' ? [] : orderStockLines(order.items);
      const invRefs = lines.map(l => adminDb.collection('inventory').doc(l.sku));
      const invSnaps = await Promise.all(invRefs.map(r => tx.get(r)));

      tx.update(ref, {
        status: 'cancelled',
        cancelledAt: now,
        updatedAt: FieldValue.serverTimestamp(),
        // Pedido pago: fica marcado como estorno pendente até o lojista
        // confirmar no painel que devolveu o dinheiro.
        ...(paid ? { 'payment.refundStatus': 'pending' } : {}),
        ...(mode === 'await_return' ? { restockPending: true } : {}),
        ...timelineNoPedido(
          tx,
          ref,
          { status: 'cancelled', at: now, note },
          ...(mode === 'await_return'
            ? [
                {
                  status: 'cancelled',
                  at: now,
                  note: 'O pacote já estava com a transportadora: as peças voltam ao estoque quando ele chegar de volta na loja.',
                },
              ]
            : []),
        ),
      });

      for (let i = 0; i < lines.length; i++) {
        if (!invSnaps[i].exists) continue;
        tx.update(
          invRefs[i],
          mode === 'release'
            ? { reserved: FieldValue.increment(-lines[i].quantity), updatedAt: FieldValue.serverTimestamp() }
            : {
                quantity: FieldValue.increment(lines[i].quantity),
                history: FieldValue.arrayUnion(orderStockLog(orderId, 'order_cancel', lines[i].quantity, i, now)),
                updatedAt: FieldValue.serverTimestamp(),
              },
        );
      }
    });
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

  revalidarEstoqueDoPedido((cancelled as { items?: unknown } | null)?.items);
  if (pecasDeVolta) await liberarPecasDoPedido(orderId);
  await releaseCouponUse(unpaidCouponCode, (cancelled as { userId?: string } | null)?.userId);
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
      await anotarTimeline(ref, {
        status: 'cancelled',
        at: new Date().toISOString(),
        note: 'Não foi possível cancelar a corrida na Uber automaticamente. Cancele pelo app da Uber.',
      }).catch(() => {});
    }
  }

  // Melhor esforço, como a Uber: se os Correios recusarem, fica na timeline.
  const pre = prePostagemToCancel as { id: string; codigoObjeto: string } | null;
  let prePostagemCancelFailed = false;
  if (pre) {
    try {
      await cancelPrePostagem(pre.id);
    } catch (err) {
      prePostagemCancelFailed = true;
      console.error('[admin-cancel] cancelPrePostagem falhou:', err);
      await anotarTimeline(ref, {
        status: 'cancelled',
        at: new Date().toISOString(),
        note: `Não foi possível cancelar a etiqueta ${pre.codigoObjeto} nos Correios. Se a coleta passar, recuse o pacote.`,
      }).catch(() => {});
    }
  }

  const c = cancelled as {
    userId?: string;
    items?: unknown;
    totalCents?: number;
    wasPaid: boolean;
    emTransito?: boolean;
    byCustomer?: boolean;
  } | null;
  // O motivo digitado no painel vai no e-mail (o painel diz que o cliente vê).
  if (c) {
    await notifyOrderCancelled(orderId, c, {
      refund: c.wasPaid,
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
    ...(prePostagemCancelFailed ? { prePostagemCancelFailed: true } : {}),
  });
}
