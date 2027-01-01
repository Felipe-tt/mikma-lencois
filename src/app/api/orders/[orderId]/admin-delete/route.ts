import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { releaseOrderPieces } from '@/lib/inventory/pieces.server';
import { revalidateOrderStock } from '@/lib/inventory/revalidateStock';
import { releaseCouponUse } from '@/lib/orders/couponUsage';
import { deleteOrderTrail, deleteOrderWithStock, type DeletedOrder } from '@/lib/orders/repository.server';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireAdmin, getClientIp, tooManyRequests } from '@/lib/platform/security';
import { cancelPrePosting } from '@/lib/shipping/correiosPrePosting';
import { recomputeShippingLedger } from '@/lib/shipping/shippingLedger';
import { uberCancelDelivery } from '@/lib/shipping/uberDirect';

/**
 * POST /api/orders/[orderId]/admin-delete
 *
 * Só admin: apaga qualquer pedido, menos o que ainda espera pagamento, e o
 * rastro dele:
 * - estoque: tira do histórico as movimentações do pedido e desfaz o efeito
 *   delas (venda paga volta pro estoque). Pedido entregue é exceção: as peças saíram da loja de
 *   verdade, então a saída continua no estoque e no histórico;
 * - cupom: devolve o uso, se ainda não foi devolvido;
 * - notificações do painel e trocas/devoluções ligadas ao pedido;
 * - corrida da Uber em andamento e etiqueta dos Correios são canceladas.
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

  let deleted: DeletedOrder;
  try {
    deleted = await deleteOrderWithStock(orderId);
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message === 'NOT_FOUND') return NextResponse.json({ error: 'Pedido não encontrado.' }, { status: 404 });
    if (message === 'PENDING_PAYMENT') {
      return NextResponse.json(
        { error: 'O cliente ainda pode pagar este pedido. Cancele primeiro e depois apague.' },
        { status: 409 },
      );
    }
    if (message === 'DISPATCHING') {
      return NextResponse.json(
        { error: 'O pedido está sendo despachado pela Uber agora. Aguarde alguns segundos e tente de novo.' },
        { status: 409 },
      );
    }
    console.error('[admin-delete]', err);
    return NextResponse.json({ error: 'Não foi possível apagar o pedido. Tente de novo.' }, { status: 500 });
  }

  // Pedido apagado antes de entregar: as peças bipadas no pacote voltam ao estoque.
  const { couponCode, couponUid, uberToCancel: uber, pecasDeVolta, items } = deleted;
  revalidateOrderStock(items);
  if (pecasDeVolta) await releaseOrderPieces(orderId);
  await releaseCouponUse(couponCode, couponUid);

  // Rastro fora do pedido: notificações do painel e trocas/devoluções.
  await deleteOrderTrail(orderId).catch(err =>
    console.error('[admin-delete] falha ao limpar notificações/trocas (ignorado):', err),
  );

  // O frete do pedido apagado sai do caixa de frete (melhor esforço).
  await recomputeShippingLedger().catch(err =>
    console.error('[admin-delete] falha ao refazer o caixa de frete (ignorado):', err),
  );

  // Melhor esforço: o pedido já foi apagado; se a Uber recusar, avisa o admin.
  let uberCancelFailed = false;
  if (uber) {
    try {
      await uberCancelDelivery(uber.id, 'other', 'Pedido removido pela loja', uber.sandbox);
    } catch (err) {
      uberCancelFailed = true;
      console.error('[admin-delete] uberCancelDelivery falhou:', err);
    }
  }

  let prePostagemCancelFailed = false;
  if (deleted.prePostagemId) {
    try {
      await cancelPrePosting(deleted.prePostagemId);
    } catch (err) {
      prePostagemCancelFailed = true;
      console.error('[admin-delete] cancelPrePostagem falhou:', err);
    }
  }

  return NextResponse.json({
    ok: true,
    ...(uberCancelFailed ? { uberCancelFailed: true } : {}),
    ...(prePostagemCancelFailed ? { prePostagemCancelFailed: true } : {}),
  });
}
