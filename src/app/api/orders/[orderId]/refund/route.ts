import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { notifyOrderRefunded } from '@/lib/email/cancelledEmail';
import { claimRefund, closeRefund, releaseRefundClaim } from '@/lib/orders/repository.server';
import { refundSchema } from '@/lib/orders/schema';
import { refundCharge } from '@/lib/payments/abacatepayApi';
import { logErroPagamento } from '@/lib/payments/erroPagamento';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { validateBody, requireStaff, limitPerMinute } from '@/lib/platform/security';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { notifySeller } from '@/lib/push/notifySeller';
import { staffName } from '@/lib/staff/staffName';
import { formatCurrency } from '@/lib/utils/format';

/**
 * POST /api/orders/[orderId]/refund
 *
 * Estorna pela AbacatePay (sempre o valor total) um pedido pago e cancelado,
 * ou um pagamento que chegou depois do cancelamento. PIX transparente usa
 * /transparents/refund; cartão (checkout hospedado), /checkouts/refund.
 * Pagamento confirmado "por fora" não passa pela AbacatePay e não tem o que
 * estornar aqui (o painel mantém o "Já devolvi por fora").
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;
  const staff = await staffName(decoded);
  const limited = await limitPerMinute(req, 'refund', uid, 10);
  if (limited) return limited;
  const parsed = await validateBody(req, refundSchema);
  if (!parsed.ok) return parsed.response;

  // Trava: marca "processing" na transação para dois cliques (ou duas abas)
  // não mandarem dois estornos.
  const claim = await claimRefund(orderId);
  if ('error' in claim) return NextResponse.json({ error: claim.error }, { status: claim.status });

  const reason = parsed.data.reason?.trim() || `Pedido #${orderId.slice(-8).toUpperCase()} cancelado`;
  const result = await refundCharge(claim.kind, claim.chargeId, reason, claim.sandbox);

  if (!result.ok) {
    // Timeout/sem resposta: o estorno PODE ter sido feito. Fica "processing"
    // (o webhook transparent.refunded/checkout.refunded fecha) e o vendedor é
    // avisado para conferir antes de tentar de novo.
    if (result.status === 0) {
      return NextResponse.json(
        {
          error:
            'A AbacatePay não respondeu. O estorno pode ter sido feito: confira em alguns minutos antes de tentar de novo.',
        },
        { status: 504 },
      );
    }
    await releaseRefundClaim(orderId);
    // 401 "Insufficient permissions": a chave de API não tem a permissão de
    // estorno (cada rota exige a sua, ver Autenticação nas docs).
    if (result.status === 401) {
      return NextResponse.json(
        {
          error:
            'A chave da AbacatePay não tem permissão de estorno. Ative a permissão de reembolso na chave (painel da AbacatePay) ou estorne por lá e marque como feito.',
        },
        { status: 502 },
      );
    }
    logErroPagamento('refund', result.status, result.error);
    return NextResponse.json(
      {
        error:
          'O estorno não foi aceito agora. Tente de novo daqui a pouco. Se continuar, devolva o dinheiro por fora e marque como feito.',
      },
      { status: 502 },
    );
  }

  const brl = formatCurrency(claim.totalCents);
  // Transação: o webhook do estorno pode ter chegado antes e já fechado o
  // pedido (e avisado o cliente). Só quem fecha agora manda o e-mail.
  const closedHere = await closeRefund(
    orderId,
    uid,
    result.data.id,
    `Estorno de ${brl} feito pela AbacatePay por ${staff}`,
  );
  if (closedHere) await notifyOrderRefunded(orderId, closedHere, true);
  const short = orderId.slice(-8).toUpperCase();
  await notifyInApp({
    type: 'refund_done',
    message: `${brl} estornados ao cliente do pedido #${short} (cancelamento)`,
    orderId,
    url: `/painel/pedidos/${orderId}`,
  }).catch(() => {});
  await notifySeller({
    title: `${brl} estornados`,
    body: `Pedido #${short} cancelado · estorno pela AbacatePay`,
    url: `/painel/pedidos/${orderId}`,
    data: { orderId, event: 'refund_done' },
  });
  return NextResponse.json({ ok: true, refundId: result.data.id });
}
