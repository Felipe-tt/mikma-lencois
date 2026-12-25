/**
 * POST /api/shipping/uber-webhook
 * Recebe eventos do Uber Direct e sincroniza o pedido no Firestore.
 *
 * Eventos configurados no painel:
 *   event.delivery_status  → atualiza status do pedido (o principal)
 *   event.courier_update   → atualiza info do entregador (nome, ETA)
 *   event.refund_request   → guarda o reembolso da Uber e avisa a equipe
 *
 * UBER_DIRECT_WEBHOOK_SECRET configurada como variável de ambiente
 * (painel do Uber Direct → Webhooks → Signing key). Nunca hardcode
 * o valor real aqui, se precisar rotacionar, gere um novo no painel
 * do Uber e atualize a env var no Cloud Run.
 */

import { createHmac, timingSafeEqual } from 'crypto';

import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { readBodyBytes } from '@/lib/platform/body';
import { rateLimitRetryAfter, rateLimit } from '@/lib/platform/rateLimit';
import { tooManyRequests, getClientIp } from '@/lib/platform/security';
import { aplicarStatusColeta } from '@/lib/returns/coletaUber';
import {
  applyUberStatus,
  courierUpdate,
  ensureRoutePoints,
  gravarLigacaoEntregador,
  markCourierImminent,
  recordUberRefund,
  applyUberReturnStatus,
  type CourierInfo,
} from '@/lib/shipping/uberDeliverySync';
import { uberDirectWebhookSecret, uberPincode, uberReturnId } from '@/lib/shipping/uberDirect';

import { uberWebhookSchema } from './schema';

function verifySignature(rawBody: Buffer, header: string): boolean {
  // Testa contra os dois secrets configurados (produção e sandbox), o
  // toggle de ambiente é por pedido (delivery.uberSandbox), não global, então
  // um webhook de qualquer um dos dois apps pode legitimamente chegar aqui.
  // uberDirectWebhookSecret le do secret consolidado UBER_DIRECT_CREDS/
  // UBER_DIRECT_SANDBOX_CREDS (JSON), com fallback pras vars antigas.
  const secrets = [uberDirectWebhookSecret(false), uberDirectWebhookSecret(true)].filter((s): s is string => !!s);
  if (secrets.length === 0) {
    console.error('[uber-webhook] nenhum UBER_DIRECT_WEBHOOK_SECRET configurado, rejeitando (fail-closed)');
    return false;
  }
  const received = header.replace(/^sha256=/, '');
  let receivedBuf: Buffer;
  try {
    receivedBuf = Buffer.from(received, 'hex');
  } catch {
    return false;
  }
  return secrets.some(secret => {
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    try {
      return (
        receivedBuf.length === Buffer.from(expected, 'hex').length &&
        timingSafeEqual(receivedBuf, Buffer.from(expected, 'hex'))
      );
    } catch {
      return false;
    }
  });
}

export async function POST(req: NextRequest) {
  // Defesa contra flood, a Uber manda poucos eventos por corrida em
  // operação normal; isso só protege contra abuso/DoS na URL pública.
  const ip = getClientIp(req);
  if (!(await rateLimit(`uber-webhook-ip:${ip}`, 60, 60_000))) {
    return tooManyRequests(rateLimitRetryAfter(`uber-webhook-ip:${ip}`), 'too many requests');
  }

  // Evento da Uber tem poucos KB; corpo gigante é abuso. Sem Content-Length
  // (envio em partes) a leitura para assim que passa do teto.
  let rawBody: Buffer;
  try {
    rawBody = Buffer.from(await readBodyBytes(req, 64 * 1024));
  } catch {
    return NextResponse.json({ error: 'payload too large' }, { status: 413 });
  }
  const sig = req.headers.get('x-postmates-signature') ?? req.headers.get('x-uber-signature') ?? '';

  if (!verifySignature(rawBody, sig)) {
    return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody.toString('utf-8'));
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }

  const validated = uberWebhookSchema.safeParse(payload);
  if (!validated.success) {
    console.warn('[uber-webhook] payload inválido:', validated.error.issues[0]?.message);
    return NextResponse.json({ error: 'invalid payload' }, { status: 400 });
  }
  payload = validated.data;

  // BUG CRÍTICO CORRIGIDO: o payload real da Uber Direct usa "kind" pro
  // tipo de evento (ex: "event.delivery_status", "event.courier_update"),
  // não "event_type". Com o nome errado, eventType SEMPRE vinha undefined
  // pra qualquer webhook real da Uber — nenhum status ou posição do
  // entregador nunca chegava a atualizar o pedido, silenciosamente (o
  // webhook só retornava 200 {ok:true} de qualquer jeito, então nunca
  // apareceu como erro pra ninguém notar). Confirmado nos exemplos oficiais:
  // developer.uber.com/docs/deliveries/daas/references/api/webhooks/
  // delivery-status-webhook e .../courier-update-webhook.
  const eventType = (payload.kind ?? payload.event_type) as string | undefined;
  const data = payload.data as Record<string, unknown> | undefined;
  // resource_id pode vir número (o schema aceita): sem String() o
  // startsWith abaixo quebrava e a Uber reenviava o evento sem fim.
  const rawId = payload.delivery_id ?? data?.id ?? payload.resource_id;
  const deliveryId = rawId === undefined || rawId === null || rawId === '' ? undefined : String(rawId);

  if (!deliveryId) return NextResponse.json({ ok: true });

  // Busca o pedido pelo deliveryId
  const snap = await adminDb
    .collection('orders')
    .where('delivery.uberDirectDeliveryId', '==', deliveryId)
    .limit(1)
    .get();

  if (snap.empty) {
    const uberStatus = (data?.status ?? payload.status) as string | undefined;
    // Corrida de volta (ret_...): o pacote que ninguém recebeu voltando à loja.
    if (deliveryId.startsWith('ret_')) {
      const back = await adminDb.collection('orders').where('delivery.uberReturn.id', '==', deliveryId).limit(1).get();
      if (!back.empty) {
        if (eventType === 'event.delivery_status' && uberStatus) {
          await applyUberReturnStatus(
            back.docs[0].ref,
            deliveryId,
            uberStatus,
            data?.tracking_url as string | undefined,
          );
        }
        return NextResponse.json({ ok: true });
      }
    }
    // Corrida de coleta de troca (o entregador busca na casa do cliente).
    if (
      eventType === 'event.delivery_status' &&
      uberStatus &&
      (await aplicarStatusColeta(deliveryId, uberStatus, data?.tracking_url as string | undefined))
    ) {
      return NextResponse.json({ ok: true });
    }
    if (eventType !== 'event.courier_update') {
      console.warn('[uber-webhook] pedido não encontrado para deliveryId:', deliveryId);
    }
    return NextResponse.json({ ok: true });
  }

  const orderRef = snap.docs[0].ref;
  const orderData = snap.docs[0].data();

  // Evento de teste (sandbox) não mexe em pedido de produção.
  if (payload.live_mode === false && !orderData.delivery?.uberSandbox) {
    console.warn('[uber-webhook] evento de teste para corrida de produção, ignorado:', deliveryId);
    return NextResponse.json({ ok: true });
  }

  // ── event.refund_request ──────────────────────────────────────────────────
  if (eventType === 'event.refund_request') {
    await recordUberRefund(orderRef, data);
    return NextResponse.json({ ok: true });
  }

  // ── event.delivery_status ─────────────────────────────────────────────────
  if (eventType === 'event.delivery_status') {
    // status também vem no nível raiz do payload (payload.status) além de
    // dentro de data, usa os dois como fallback.
    const uberStatus = (data?.status ?? payload.status) as string | undefined;
    if (!uberStatus) return NextResponse.json({ ok: true });

    await applyUberStatus(orderRef, deliveryId, uberStatus, {
      trackingUrl: data?.tracking_url as string | undefined,
      dropoffEta: data?.dropoff_eta as string | undefined,
      courier: data?.courier as CourierInfo | undefined,
      returnId: uberReturnId(data as Parameters<typeof uberReturnId>[0]),
    });
    // Código da entrega (PIN), quando a criação da corrida não o devolveu.
    const pin = uberPincode(data as Parameters<typeof uberPincode>[0]);
    if (pin && pin !== orderData.delivery?.pin && orderData.delivery?.uberDirectDeliveryId === deliveryId) {
      await orderRef.update({ 'delivery.pin': pin }).catch(() => {});
    }
    // Mesmo status, agora com o entregador a 1 minuto (doc: courier_imminent).
    if (data?.courier_imminent === true) await markCourierImminent(orderRef, deliveryId, uberStatus);
    return NextResponse.json({ ok: true });
  }

  // ── event.courier_update ──────────────────────────────────────────────────
  if (eventType === 'event.courier_update') {
    const courier = data?.courier as (CourierInfo & { location?: { lat?: number; lng?: number } }) | undefined;
    if (!courier) return NextResponse.json({ ok: true });

    // Posição ao vivo, chega a cada ~20s enquanto o motoboy está a caminho.
    // Vem em payload.location (nível raiz), não em data.courier.location,
    // confirmado no exemplo oficial da Uber (.../courier-update-webhook);
    // data.courier.location fica como fallback.
    const location = (payload.location ?? courier.location) as { lat?: number; lng?: number } | undefined;
    const update = {
      updatedAt: FieldValue.serverTimestamp(),
      ...courierUpdate(courier, location, {
        pickupEta: data?.pickup_eta as string | undefined,
        dropoffEta: data?.dropoff_eta as string | undefined,
      }),
    };

    await orderRef.update(update);
    await gravarLigacaoEntregador(orderRef, courier, deliveryId);
    console.log(`[uber-webhook] ${orderRef.id}: courier_update, ${courier.name ?? '?'}`);

    await ensureRoutePoints(orderRef, orderData, { vehicleType: courier.vehicle_type });

    return NextResponse.json({ ok: true });
  }

  // Evento desconhecido, retorna 200 para o Uber não retentar
  return NextResponse.json({ ok: true });
}
