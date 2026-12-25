import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { orderStockLines } from '@/lib/inventory/orderStockLines';
import { liberarPecasDoPedido } from '@/lib/inventory/pecas.server';
import { revalidarEstoqueDoPedido } from '@/lib/inventory/revalidarEstoque';
import { orderCode } from '@/lib/inventory/stockHistory';
import { releaseCouponUse } from '@/lib/orders/couponUsage';
import { custosRef } from '@/lib/orders/custosInternos';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireAdmin, getClientIp, tooManyRequests } from '@/lib/platform/security';
import { custosTrocaRef } from '@/lib/returns/custosTroca';
import { recomputeShippingLedger } from '@/lib/shipping/shippingLedger';
import { uberCancelDelivery } from '@/lib/shipping/uberDirect';

const PAID_ACTIVE = new Set(['paid', 'preparing', 'shipped']);

interface StockEntry {
  order?: string;
  source?: string;
  type?: 'in' | 'out';
  quantity?: number;
}

/**
 * POST /api/orders/[orderId]/admin-delete
 *
 * Só admin: apaga qualquer pedido, em qualquer status, e o rastro dele:
 * - estoque: tira do histórico as movimentações do pedido e desfaz o efeito
 *   delas (venda paga volta pro estoque; reserva de PIX em aberto é
 *   liberada). Pedido entregue é exceção: as peças saíram da loja de
 *   verdade, então a saída continua no estoque e no histórico;
 * - cupom: devolve o uso, se ainda não foi devolvido;
 * - notificações do painel e trocas/devoluções ligadas ao pedido;
 * - corrida da Uber em andamento é cancelada.
 * Sem e-mail pro cliente. O vendedor continua só podendo apagar cancelado
 * sem pagamento, pelo painel.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  // checkRevoked: admin rebaixado não apaga com token antigo.
  const who = await requireAdmin(req);
  if (who instanceof NextResponse) return who;
  const uid = who.uid;

  if (
    !(await rateLimit(`admin-delete:${uid}`, 30, 60_000)) ||
    !(await rateLimit(`admin-delete-ip:${getClientIp(req)}`, 60, 60_000))
  ) {
    return tooManyRequests(rateLimitRetryAfter(`admin-delete:${uid}`), 'Muitas tentativas. Aguarde um pouco.');
  }

  const ref = adminDb.collection('orders').doc(orderId);
  let couponCode: string | undefined;
  let couponUid: string | undefined;
  let uberToCancel: { id: string; sandbox: boolean } | null = null;
  // Pedido apagado antes de entregar: as peças bipadas no pacote voltam ao estoque.
  let pecasDeVolta = false;
  let items: unknown;

  try {
    await adminDb.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error('NOT_FOUND');
      const order = snap.data()!;
      const lockAt = (order.delivery as { dispatchLockAt?: number } | undefined)?.dispatchLockAt ?? 0;
      if (Date.now() - lockAt < 2 * 60_000) throw new Error('DISPATCHING');

      const delivered = order.status === 'delivered';
      items = order.items;
      pecasDeVolta = !delivered;
      const code = orderCode(orderId);
      const uberId = order.delivery?.uberDirectDeliveryId as string | undefined;
      uberToCancel =
        order.status === 'shipped' && uberId ? { id: uberId, sandbox: !!order.delivery?.uberSandbox } : null;
      // O uso do cupom já foi devolvido quando um pedido não pago foi
      // cancelado; nos outros casos, devolve agora.
      const couponReleased = order.status === 'cancelled' && !order.payment?.paidAt;
      couponCode = couponReleased ? undefined : (order.couponCode as string | undefined);
      couponUid = order.userId as string | undefined;

      // Quantidade do pedido por SKU (com a fronha trocada, se houver).
      const qtyBySku = new Map<string, number>();
      for (const l of orderStockLines(order.items)) {
        qtyBySku.set(l.sku, (qtyBySku.get(l.sku) ?? 0) + l.quantity);
      }
      const skus = [...qtyBySku.keys()];
      // Pago e ainda na loja ou a caminho: o estoque foi debitado.
      const debited = PAID_ACTIVE.has(order.status);
      const invRefs = skus.map(sku => adminDb.collection('inventory').doc(sku));
      const invSnaps = await Promise.all(invRefs.map(r => tx.get(r)));

      invSnaps.forEach((inv, i) => {
        if (!inv.exists) return;
        const history = (inv.data()!.history ?? []) as StockEntry[];
        const mine = (e: StockEntry) => e.order === code && (e.source === 'online_sale' || e.source === 'order_cancel');
        const update: Record<string, unknown> = {};
        if (!delivered) {
          // Desfaz o líquido das movimentações do pedido (saída da venda
          // menos a volta do cancelamento) e some com elas do histórico.
          // Pedido de antes do histórico automático não tem movimentação
          // registrada: devolve pelo status.
          const net = history.some(mine)
            ? history.filter(mine).reduce((n, e) => n + (e.type === 'out' ? 1 : -1) * (e.quantity ?? 0), 0)
            : debited
              ? (qtyBySku.get(skus[i]) ?? 0)
              : 0;
          if (history.some(mine)) update.history = history.filter(e => !mine(e));
          if (net) update.quantity = FieldValue.increment(net);
        }
        // PIX em aberto: só reservado, libera a reserva.
        if (order.status === 'pending_payment') update.reserved = FieldValue.increment(-(qtyBySku.get(skus[i]) ?? 0));
        if (Object.keys(update).length) tx.update(invRefs[i], { ...update, updatedAt: FieldValue.serverTimestamp() });
      });

      tx.delete(ref);
      tx.delete(custosRef(ref));
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message === 'NOT_FOUND') return NextResponse.json({ error: 'Pedido não encontrado.' }, { status: 404 });
    if (message === 'DISPATCHING') {
      return NextResponse.json(
        { error: 'O pedido está sendo despachado pela Uber agora. Aguarde alguns segundos e tente de novo.' },
        { status: 409 },
      );
    }
    console.error('[admin-delete]', err);
    return NextResponse.json({ error: 'Não foi possível apagar o pedido. Tente de novo.' }, { status: 500 });
  }

  revalidarEstoqueDoPedido(items);
  if (pecasDeVolta) await liberarPecasDoPedido(orderId);
  await releaseCouponUse(couponCode, couponUid);

  // Rastro fora do pedido: notificações do painel e trocas/devoluções.
  await Promise.all([
    adminDb.collection('notifications').doc('seller').collection('items').where('orderId', '==', orderId).get(),
    adminDb.collection('returns').where('orderId', '==', orderId).get(),
  ])
    .then(async ([notifs, returns]) => {
      const batch = adminDb.batch();
      notifs.docs.slice(0, 400).forEach(d => batch.delete(d.ref));
      // Cada troca leva junto os custos internos dela (coleta pela Uber).
      returns.docs.slice(0, 40).forEach(d => {
        batch.delete(d.ref);
        batch.delete(custosTrocaRef(d.ref));
      });
      await batch.commit();
    })
    .catch(err => console.error('[admin-delete] falha ao limpar notificações/trocas (ignorado):', err));

  // O frete do pedido apagado sai do caixa de frete (melhor esforço).
  await recomputeShippingLedger().catch(err =>
    console.error('[admin-delete] falha ao refazer o caixa de frete (ignorado):', err),
  );

  // Melhor esforço: o pedido já foi apagado; se a Uber recusar, avisa o admin.
  let uberCancelFailed = false;
  const uber = uberToCancel as { id: string; sandbox: boolean } | null;
  if (uber) {
    try {
      await uberCancelDelivery(uber.id, 'other', 'Pedido removido pela loja', uber.sandbox);
    } catch (err) {
      uberCancelFailed = true;
      console.error('[admin-delete] uberCancelDelivery falhou:', err);
    }
  }

  return NextResponse.json({ ok: true, ...(uberCancelFailed ? { uberCancelFailed: true } : {}) });
}
