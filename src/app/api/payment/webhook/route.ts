import * as Sentry from '@sentry/nextjs';
import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { notifyDuplicateRefunded, notifyOrderRefunded } from '@/lib/email/cancelledEmail';
import { adminDb } from '@/lib/firebase/admin';
import { confirmOrderPaid } from '@/lib/orders/confirmPayment';
import { expirePixOrder } from '@/lib/orders/expirePixOrder';
import { isExtraCharge } from '@/lib/orders/extraCharge';
import { timelineNoPedido } from '@/lib/orders/gravarTimeline';
import { verifyChargePaid } from '@/lib/orders/verifyCharge';
import { verifyAbacateWebhook } from '@/lib/payments/abacatepayWebhook';
import { readBodyText } from '@/lib/platform/body';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { getClientIp, tooManyRequests } from '@/lib/platform/security';
import { notifySeller } from '@/lib/push/notifySeller';
import { formatCurrency } from '@/lib/utils/format';

import { webhookSchema } from './schema';

export async function POST(req: NextRequest) {
  // Defesa contra flood, a AbacatePay manda poucos eventos por transação
  // em operação normal; isso só protege contra abuso/DoS na URL pública.
  const ip = getClientIp(req);
  if (!(await rateLimit(`payment-webhook-ip:${ip}`, 60, 60_000))) {
    return tooManyRequests(rateLimitRetryAfter(`payment-webhook-ip:${ip}`), 'Too many requests');
  }

  // Limite antes da verificação (barato), já na leitura. 64 KB: eventos de
  // checkout trazem itens e cliente; os 8 KB de antes podiam recusar um
  // webhook legítimo.
  let rawBody: string;
  try {
    rawBody = await readBodyText(req, 65_536);
  } catch {
    return NextResponse.json({ error: 'Payload muito grande' }, { status: 413 });
  }

  // Aceita os esquemas de assinatura da API v2 (Standard Webhooks e o legado
  // com ?webhookSecret=) e o formato que a loja já usava. Ver o lib.
  const verification = verifyAbacateWebhook(
    rawBody,
    req.headers,
    req.nextUrl.searchParams,
    process.env.ABACATEPAY_WEBHOOK_SECRET,
  );
  if (!verification.ok) {
    console.warn('[webhook] assinatura recusada:', verification.reason);
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  // Standard Webhooks manda o nome do evento em `type` (legado: `event`).
  if (typeof parsed.event !== 'string' && typeof parsed.type === 'string') parsed.event = parsed.type;

  const validated = webhookSchema.safeParse(parsed);
  if (!validated.success) {
    console.warn('Webhook payload inválido:', validated.error.issues[0]?.message);
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }

  const { event: eventType, data } = validated.data as {
    event: string;
    data: { transparent: Record<string, unknown>; customer?: Record<string, unknown>; reason?: string };
  };

  // Id da entrega: reenvios automáticos repetem o mesmo, então serve de
  // chave para não processar duas vezes (alertas de estorno e disputa não
  // são idempotentes por si). Só é gravado depois do sucesso.
  const deliveryId = verification.deliveryId ?? (typeof parsed.id === 'string' ? parsed.id : null);
  const deliveryRef = deliveryId
    ? adminDb.collection('webhook_deliveries').doc(deliveryId.replace(/[^\w-]/g, '_').slice(0, 120))
    : null;
  if (deliveryRef && (await deliveryRef.get()).exists) {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  console.log('Webhook received:', eventType);

  // Confirmação de pagamento (transação + estoque + notificações + email)
  // vive em src/lib/orders/confirmPayment.ts, compartilhada com a
  // confirmação manual do painel (/api/orders/[id]/mark-paid-manually).

  // A v2 da API não manda mais `transparent.expired` (não está na lista de
  // eventos de @abacatepay/types). Fica por compatibilidade; quem expira o
  // PIX hoje é a checagem em /api/orders/[id]/check-payment e o cron.
  if (eventType === 'transparent.expired') {
    const orderId = data.transparent.externalId as string | undefined;
    if (orderId) {
      try {
        await expirePixOrder(orderId, data.transparent.id as string | undefined, 'PIX expirou sem pagamento');
      } catch (err) {
        console.error('Failed to expire order %s:', orderId, err);
        Sentry.captureException(err, { tags: { route: 'payment-webhook', step: 'expire-order' }, extra: { orderId } });
        return NextResponse.json({ error: 'Falha ao expirar pedido' }, { status: 500 });
      }
    }
  }

  if (eventType === 'transparent.completed') {
    const transparent = data.transparent;
    const txId = typeof transparent.id === 'string' ? transparent.id : '';
    const orderId = chargeOrderId(transparent);

    if (!orderId) {
      console.error('transparent.completed missing externalId, txId:', txId);
      return NextResponse.json({ ok: true });
    }
    // Sem o id da cobrança não há o que conferir. Antes caía no
    // txId.startsWith e respondia 500: a AbacatePay reenviava para sempre.
    if (!txId) {
      console.error('transparent.completed missing id, orderId:', orderId);
      return NextResponse.json({ ok: true, ignored: true });
    }

    const gate = await gateCharge(orderId, txId, parsed.devMode);
    if (gate) return gate;
    try {
      const label = txId.startsWith('card_') ? 'Cartão aprovado' : 'PIX confirmado';
      await confirmOrderPaid(
        orderId,
        txId,
        `${label} · txId: ${txId.slice(-8)}`,
        undefined,
        chargePaidCents(transparent),
      );
    } catch {
      // Falha transitória (contenção, timeout): 500 faz a AbacatePay
      // reenviar o evento. confirmOrderPaid é idempotente.
      return NextResponse.json({ error: 'Falha ao confirmar pagamento' }, { status: 500 });
    }
  }

  if (eventType === 'checkout.completed') {
    // Card checkout, data envelope has { checkout: { id, externalId, ... } }
    const checkoutData = (data as Record<string, unknown>).checkout as Record<string, unknown> | undefined;
    const txId = (checkoutData?.id ?? '') as string;
    const orderId = checkoutData?.externalId as string | undefined;

    if (!orderId) {
      console.error('checkout.completed missing externalId, txId:', txId);
      return NextResponse.json({ ok: true });
    }

    const gate = await gateCharge(orderId, txId, parsed.devMode);
    if (gate) return gate;
    try {
      await confirmOrderPaid(
        orderId,
        txId,
        `Cartão confirmado · checkoutId: ${txId.slice(-8)}`,
        undefined,
        chargePaidCents(checkoutData),
      );
    } catch {
      // Falha transitória (contenção, timeout): 500 faz a AbacatePay
      // reenviar o evento. confirmOrderPaid é idempotente.
      return NextResponse.json({ error: 'Falha ao confirmar pagamento' }, { status: 500 });
    }
  }

  // Always 200 for other event types (transparent.refunded, subscription.*, etc.)
  // ── Estorno feito (pelo painel ou direto na AbacatePay) ────────────────
  if (eventType === 'transparent.refunded' || eventType === 'checkout.refunded') {
    const charge = (
      eventType === 'transparent.refunded' ? data.transparent : (data as Record<string, unknown>).checkout
    ) as Record<string, unknown> | undefined;
    const orderId = chargeOrderId(charge);
    if (orderId && !(await otherEnvironment(orderId, parsed.devMode))) {
      try {
        await markOrderRefunded(orderId, (charge?.id as string) ?? '', data.reason);
      } catch (err) {
        Sentry.captureException(err, { tags: { route: 'payment-webhook', step: 'refunded' }, extra: { orderId } });
        return NextResponse.json({ error: 'Falha ao registrar estorno' }, { status: 500 });
      }
    }
  }

  // ── Contestação (chargeback/MED): aberta, ganha ou perdida ───────────────
  // *.lost: o webhook v2 avisa a contestação perdida num evento próprio, e o
  // status da cobrança nele pode não ser REFUNDED: vale como perdida.
  const lost = eventType === 'transparent.lost' || eventType === 'checkout.lost';
  if (eventType === 'transparent.disputed' || eventType === 'checkout.disputed' || lost) {
    const charge = (
      eventType.startsWith('transparent.') ? data.transparent : (data as Record<string, unknown>).checkout
    ) as Record<string, unknown> | undefined;
    const orderId = chargeOrderId(charge);
    if (orderId && !(await otherEnvironment(orderId, parsed.devMode))) {
      try {
        await recordDispute(
          orderId,
          lost ? 'REFUNDED' : String(charge?.status ?? ''),
          data.reason,
          String(charge?.id ?? ''),
        );
      } catch (err) {
        Sentry.captureException(err, { tags: { route: 'payment-webhook', step: 'disputed' }, extra: { orderId } });
        return NextResponse.json({ error: 'Falha ao registrar contestação' }, { status: 500 });
      }
    }
  }

  if (deliveryRef) {
    // expireAt: o TTL do Firestore apaga depois de 3 dias (reenvio vem em horas).
    await deliveryRef
      .set({ event: eventType, at: FieldValue.serverTimestamp(), expireAt: new Date(Date.now() + 3 * 86_400_000) })
      .catch(() => {});
  }
  return NextResponse.json({ ok: true });
}

// Pedido da cobrança: PIX e página da AbacatePay levam externalId; o cartão
// no próprio site ignora externalId e leva o pedido em metadata.orderId.
function chargeOrderId(charge: Record<string, unknown> | undefined): string | undefined {
  if (!charge) return undefined;
  if (typeof charge.externalId === 'string' && charge.externalId) return charge.externalId;
  const meta = charge.metadata as Record<string, unknown> | undefined;
  return typeof meta?.orderId === 'string' && meta.orderId ? meta.orderId : undefined;
}

// Antes de confirmar um pagamento: o aviso tem que ser do mesmo ambiente do
// pedido (teste x produção) e a cobrança tem que constar como paga na
// própria AbacatePay. Devolve a resposta para o gateway quando não segue.
async function gateCharge(orderId: string, chargeId: string, devMode: unknown): Promise<NextResponse | null> {
  const order = (await adminDb.collection('orders').doc(orderId).get()).data();
  if (!order) return NextResponse.json({ ok: true });
  const sandbox = !!(order.payment as { abacateSandbox?: boolean } | undefined)?.abacateSandbox;
  if (typeof devMode === 'boolean' && devMode !== sandbox) {
    await alertSuspicious(
      orderId,
      `aviso de ${devMode ? 'teste' : 'produção'} para pedido de ${sandbox ? 'teste' : 'produção'}`,
    );
    return NextResponse.json({ ok: true, ignored: true });
  }
  const verdict = await verifyChargePaid(chargeId, orderId, sandbox);
  if (verdict.kind === 'pending') {
    // Ainda não consta como paga: 503 faz a AbacatePay reenviar o aviso.
    return NextResponse.json({ error: 'Cobrança ainda não confirmada' }, { status: 503 });
  }
  if (verdict.kind === 'rejected') {
    await alertSuspicious(orderId, verdict.reason);
    return NextResponse.json({ ok: true, ignored: true });
  }
  return null; // 'paid' ou consulta indisponível: segue pelo aviso assinado
}

// Aviso de teste para pedido de produção (ou o contrário): não mexe no
// pedido. O webhook de teste aponta para a mesma URL da loja.
async function otherEnvironment(orderId: string, devMode: unknown): Promise<boolean> {
  if (typeof devMode !== 'boolean') return false;
  const order = (await adminDb.collection('orders').doc(orderId).get()).data();
  const sandbox = !!(order?.payment as { abacateSandbox?: boolean } | undefined)?.abacateSandbox;
  if (order && devMode !== sandbox) {
    console.warn('[webhook] aviso de outro ambiente ignorado: pedido %s', orderId);
    return true;
  }
  return false;
}

async function alertSuspicious(orderId: string, reason: string) {
  Sentry.captureMessage('payment-webhook: pagamento não confirmado na AbacatePay', {
    level: 'error',
    extra: { orderId, reason },
  });
  await adminDb
    .collection('notifications')
    .doc('seller')
    .collection('items')
    .doc()
    .set({
      type: 'payment_check',
      orderId,
      message: `Aviso de pagamento do pedido #${orderId.slice(-8).toUpperCase()} não confere com a AbacatePay (${reason}). O pedido não foi marcado como pago.`,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    })
    .catch(() => {});
}

// Valor recebido segundo o evento (centavos), quando ele traz.
function chargePaidCents(charge: Record<string, unknown> | undefined): number | undefined {
  const v = charge?.paidAmount ?? charge?.amount;
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

// Registra o estorno no pedido. Se a loja cancelou e marcou o estorno como
// pendente, fecha a pendência; se o estorno veio direto da AbacatePay num
// pedido ainda ativo, avisa o vendedor (o pedido não é cancelado sozinho:
// pode já ter sido enviado).
async function markOrderRefunded(orderId: string, chargeId: string, reason?: string) {
  const ref = adminDb.collection('orders').doc(orderId);
  // Estorno da cobrança em dobro registrado agora: o cliente recebe o aviso dele.
  let duplicateOrder: FirebaseFirestore.DocumentData | null = null;
  const order = await adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const o = snap.data()!;
    // Estorno da cobrança paga em dobro (o painel manda estornar essa): o
    // pedido segue pago. Antes virava "estornado", com e-mail de reembolso
    // ao cliente e alerta de pedido estornado ainda ativo.
    if (isExtraCharge(o.payment, chargeId)) {
      const done = (
        (o.payment as { duplicateRefundedTxIds?: string[] } | undefined)?.duplicateRefundedTxIds ?? []
      ).includes(chargeId);
      if (!done) {
        tx.update(ref, {
          'payment.duplicateRefundedTxIds': FieldValue.arrayUnion(chargeId),
          updatedAt: FieldValue.serverTimestamp(),
          ...timelineNoPedido(tx, ref, {
            status: o.status,
            at: new Date().toISOString(),
            note: `Cobrança em dobro estornada (id ${chargeId.slice(-8)}). O pedido continua pago.`,
          }),
        });
        duplicateOrder = o;
      }
      return null;
    }
    if ((o.payment as { refundStatus?: string } | undefined)?.refundStatus === 'done') return null;
    tx.update(ref, {
      'payment.refundStatus': 'done',
      'payment.refundedAt': FieldValue.serverTimestamp(),
      'payment.refundedBy': 'abacatepay',
      'payment.refundChargeId': chargeId,
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineNoPedido(tx, ref, {
        status: o.status,
        at: new Date().toISOString(),
        note: `Estorno confirmado pela AbacatePay${reason && reason !== 'Refund completed' ? ` · ${reason.slice(0, 200)}` : ''}`,
      }),
    });
    return o;
  });
  if (duplicateOrder) await notifyDuplicateRefunded(orderId, duplicateOrder, chargeId);
  if (!order) return;
  // Estorno chegou primeiro aqui (feito na AbacatePay): avisa o cliente. Pelo
  // painel o pedido já fica "done" antes, então não sai e-mail em dobro.
  await notifyOrderRefunded(orderId, order, true);
  // Cancelado, ou estorno de devolução pedido pelo painel: nada de estranho.
  if (order.status === 'cancelled' || (order.payment as { refundForReturn?: string } | undefined)?.refundForReturn) {
    return;
  }
  const code = orderId.slice(-8).toUpperCase();
  await adminDb
    .collection('notifications')
    .doc('seller')
    .collection('items')
    .doc()
    .set({
      type: 'refund',
      orderId,
      message: `O pagamento do pedido #${code} foi estornado na AbacatePay, mas o pedido continua ativo. Confira antes de enviar.`,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    })
    .catch(() => {});
  await notifySeller({
    title: 'Pagamento estornado',
    body: `#${code} · ${formatCurrency(order.totalCents as number)} · pedido ainda ativo`,
    url: `/painel/pedidos/${orderId}`,
    data: { orderId, event: 'refunded' },
  });
}

// Contestação: UNDER_DISPUTE (aberta), PAID/APPROVED (ganha), REFUNDED (perdida).
// Status ausente ou desconhecido conta como aberta: antes virava "a favor da
// loja", sem o aviso de não enviar, com o cliente contestando a compra.
async function recordDispute(orderId: string, chargeStatus: string, reason: string | undefined, chargeId: string) {
  const state =
    chargeStatus === 'REFUNDED' ? 'lost' : chargeStatus === 'PAID' || chargeStatus === 'APPROVED' ? 'won' : 'open';
  const label =
    state === 'open'
      ? 'Contestação aberta pelo cliente'
      : state === 'lost'
        ? 'Contestação perdida: valor devolvido ao cliente'
        : 'Contestação encerrada a favor da loja';
  const ref = adminDb.collection('orders').doc(orderId);
  const order = await adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const o = snap.data()!;
    // Mesmo estado já gravado (duas entregas chegando juntas, antes de uma
    // marcar webhook_deliveries): não repete a linha nem os avisos.
    const dispute = (o.payment as { dispute?: { state?: string; chargeId?: string } } | undefined)?.dispute;
    if (dispute?.state === state) return null;
    // Contestação da cobrança em dobro: perder devolve só ela, o pedido segue pago.
    const extra = isExtraCharge(o.payment, chargeId);
    // Perdida é final para a mesma cobrança: um aviso atrasado ou repetido
    // (reenvio de uma entrega que falhou antes) não a troca por aberta ou ganha.
    if (dispute?.state === 'lost' && dispute.chargeId === (extra ? chargeId : undefined)) return null;
    tx.update(ref, {
      'payment.dispute': {
        state,
        reason: (reason ?? '').slice(0, 300),
        at: new Date().toISOString(),
        ...(extra ? { chargeId } : {}),
      },
      ...(state === 'lost' && !extra
        ? {
            'payment.refundStatus': 'done',
            'payment.refundedAt': FieldValue.serverTimestamp(),
            'payment.refundedBy': 'contestacao',
          }
        : {}),
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineNoPedido(tx, ref, {
        status: o.status,
        at: new Date().toISOString(),
        note: `${label}${extra ? ` (cobrança em dobro, id ${chargeId.slice(-8)})` : ''}${reason && reason !== 'Dispute created' ? ` · ${reason.slice(0, 200)}` : ''}`,
      }),
    });
    return o;
  });
  if (!order) return;
  const code = orderId.slice(-8).toUpperCase();
  if (state === 'open') {
    Sentry.captureMessage('payment-webhook: contestação aberta', { level: 'warning', extra: { orderId } });
  }
  await adminDb
    .collection('notifications')
    .doc('seller')
    .collection('items')
    .doc()
    .set({
      type: 'dispute',
      orderId,
      message: `${label} no pedido #${code}.${state === 'open' ? ' Não envie até resolver; responda pela AbacatePay.' : ''}`,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    })
    .catch(() => {});
  await notifySeller({
    title: label,
    body: `#${code} · ${formatCurrency(order.totalCents as number)}`,
    url: `/painel/pedidos/${orderId}`,
    data: { orderId, event: 'disputed' },
  });
}
