/**
 * src/lib/shipping/uberDeliverySync.ts
 * Aplica no pedido o que a Uber Direct informa sobre a corrida: status,
 * entregador, posição, ETAs e a rota do mapa. Usado pelo webhook e pela
 * sincronização ativa (GET da corrida), que a página do pedido chama
 * enquanto a entrega está em andamento. Assim o mapa e o entregador
 * aparecem no site mesmo quando um webhook se perde ou atrasa.
 */

import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { notifyCustomerDeliveryStatus } from '@/lib/email/deliveryStatusEmail';
import { adminDb } from '@/lib/firebase/admin';
import { withInternalCosts, costsRef } from '@/lib/orders/custosInternos';
import { timelineOnOrder } from '@/lib/orders/gravarTimeline';
import type { InternalCosts } from '@/lib/orders/types';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { notifySeller } from '@/lib/push/notifySeller';
import { summarizeOrderItems } from '@/lib/push/summarizeOrderItems';
import { getSettings } from '@/lib/settings/settings';
import { fetchRoute, type RoutePoint } from '@/lib/shipping/routing';
import { recordShippingSpent } from '@/lib/shipping/shippingLedger';
import { geocodeCep } from '@/lib/shipping/shippingPricing';
import { uberGetDelivery, uberPincode, uberReturnId } from '@/lib/shipping/uberDirect';
import { saveUberProof } from '@/lib/shipping/uberProof';
import { clearUberRide } from '@/lib/shipping/uberRideReset';
import { formatCurrency } from '@/lib/utils/format';
import type { Order } from '@/types';

type DocRef = FirebaseFirestore.DocumentReference;
type DocData = FirebaseFirestore.DocumentData;

// Status Uber Direct → status interno do pedido
const STATUS_MAP: Record<string, string> = {
  pending: 'shipped', // criado, procurando entregador
  pickup: 'shipped', // entregador a caminho da loja
  pickup_complete: 'shipped', // entregador saiu com o pacote
  dropoff: 'shipped', // entregador a caminho do cliente
  delivered: 'delivered',
  canceled: 'preparing', // cancelado: volta para "preparando"
  returned: 'preparing', // devolvido: volta para "preparando"
};

const STATUS_NOTE: Record<string, string> = {
  pending: 'Procurando entregador (Uber Direct)',
  pickup: 'Entregador a caminho da loja',
  pickup_complete: 'Entregador saiu com o pacote',
  dropoff: 'Entregador a caminho do cliente',
  delivered: 'Entregue via Uber Direct',
  canceled: 'Entrega Uber Direct cancelada',
  returned: 'Entrega não feita, pacote voltando para a loja (Uber Direct)',
};

// Nem todo status vira notificação, só os que exigem atenção/ação do
// seller (chegou pra coletar, terminou, ou deu problema). "pickup_complete"
// e "dropoff" ficam só no histórico pra não empilhar push demais no
// celular pra cada micro-atualização da corrida.
// Map, não objeto: o status vem do webhook da Uber, e num objeto comum
// "constructor" ou "toString" achariam um método herdado e o chamariam.
const PUSH_ON_STATUS = new Map<string, (itemsSummary: string) => { title: string; body: string }>(
  Object.entries({
    pickup: (itemsSummary: string) => ({
      title: 'Motoboy a caminho da loja 🛵',
      body: `Uber Direct já está indo buscar: ${itemsSummary}. Deixa separado!`,
    }),
    delivered: (itemsSummary: string) => ({
      title: 'Entrega concluída ✅',
      body: `${itemsSummary} foi entregue pelo Uber Direct.`,
    }),
    canceled: (itemsSummary: string) => ({
      title: 'Entrega Uber Direct cancelada ⚠️',
      body: `Precisa despachar de novo: ${itemsSummary}`,
    }),
    returned: (itemsSummary: string) => ({
      title: 'Entrega não feita: pacote voltando ⚠️',
      body: `Ninguém recebeu ${itemsSummary}. A Uber está trazendo de volta para a loja.`,
    }),
  }),
);

const IN_APP_TYPE = new Map<string, 'uber_pickup' | 'uber_delivered' | 'uber_problem'>([
  ['pickup', 'uber_pickup'],
  ['delivered', 'uber_delivered'],
  ['canceled', 'uber_problem'],
  ['returned', 'uber_problem'],
]);

const ACTIVE_STATUSES = new Set(['pending', 'pickup', 'pickup_complete', 'dropoff']);

// Ordem da corrida em andamento. Antes da coleta a Uber pode voltar para
// "pending" (troca de entregador), então só conta depois que o pacote saiu.
const STAGE = new Map([
  ['pending', 0],
  ['pickup', 1],
  ['pickup_complete', 2],
  ['dropoff', 3],
]);

/** Status que voltaria a corrida para antes da coleta já feita. */
export function isRegression(previous: unknown, next: string): boolean {
  const a = typeof previous === 'string' ? STAGE.get(previous) : undefined;
  const n = STAGE.get(next);
  return a !== undefined && n !== undefined && a >= 2 && n < a;
}

export interface CourierInfo {
  name?: string;
  phone_number?: string;
  img_href?: string;
  vehicle_type?: string;
  vehicle_make?: string;
  vehicle_model?: string;
  vehicle_color?: string;
  vehicle_license_plate?: string;
  rating?: number | string;
  /** Onde o entregador diz que parou ("parei ao lado da árvore"). */
  unmarked_location_description?: string;
  /** Número anônimo da Uber e o código que liga ao entregador (doc: FAQ). */
  public_phone_info?: { phone_number?: string; pin_code?: string; formatted_phone_number?: string };
}

const text = (v: unknown, max = 60) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

function isCoord(p?: { lat?: number; lng?: number } | null): p is RoutePoint {
  return (
    typeof p?.lat === 'number' &&
    typeof p?.lng === 'number' &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    !(p.lat === 0 && p.lng === 0)
  );
}

// Uma tentativa de rota a cada 10 min no máximo: a sincronização roda a
// cada ~20s e geocodificação/ORS têm cota.
const ROUTE_RETRY_MS = 10 * 60_000;

/**
 * Calcula a rota loja→cliente e salva no pedido, uma vez por entrega (a rota
 * não muda, só o motoboy ao longo dela). Usa as coordenadas que a Uber
 * informa quando vêm na corrida; senão, a origem das configurações e o CEP
 * do cliente. Sem rota pelas ruas (ORS fora do ar ou sem chave), salva a
 * linha reta loja→cliente: o mapa aparece do mesmo jeito.
 * Best-effort, nunca lança.
 */
export async function ensureRoutePoints(
  orderRef: DocRef,
  orderData: DocData,
  opts: { vehicleType?: string; pickup?: RoutePoint | null; dropoff?: RoutePoint | null } = {},
): Promise<void> {
  const delivery = orderData.delivery ?? {};
  const pickup = isCoord(opts.pickup)
    ? opts.pickup
    : isCoord(delivery.pickupPoint)
      ? (delivery.pickupPoint as RoutePoint)
      : null;
  const dropoff = isCoord(opts.dropoff)
    ? opts.dropoff
    : isCoord(delivery.dropoffPoint)
      ? (delivery.dropoffPoint as RoutePoint)
      : null;
  // Rota feita pelo CEP (aproximado) é refeita quando chegam as coordenadas
  // exatas da Uber; a feita com elas pelas ruas não muda mais.
  if (delivery.routePoints?.length > 1 && (delivery.routeExact || !(pickup && dropoff))) return;
  const exact = !!(pickup && dropoff);
  const lastTry = delivery.routeAttemptAt ? Date.parse(delivery.routeAttemptAt) : 0;
  // A espera entre tentativas não vale quando antes só havia o CEP e agora
  // há as coordenadas da Uber.
  const upgrade = exact && !delivery.routeAttemptExact;
  if (!upgrade && lastTry && Date.now() - lastTry < ROUTE_RETRY_MS) return;

  try {
    await orderRef.update({ 'delivery.routeAttemptAt': new Date().toISOString(), 'delivery.routeAttemptExact': exact });

    let origin = pickup;
    if (!origin) {
      const settings = await getSettings();
      if (settings.originLat && settings.originLng) origin = { lat: settings.originLat, lng: settings.originLng };
    }
    let dest = dropoff;
    const cep = orderData.address?.cep as string | undefined;
    if (!dest && cep) dest = await geocodeCep(cep);
    if (!origin || !dest) return;

    const route = await fetchRoute(origin, dest, opts.vehicleType);
    const routePoints = route && route.length > 1 ? route : [origin, dest];
    await orderRef.update({
      'delivery.routePoints': routePoints,
      'delivery.routeExact': !!(exact && route),
    });
  } catch (err) {
    console.warn('[uber] falha ao calcular rota (best-effort, ignorado):', err);
  }
}

/**
 * Aplica um status da corrida no pedido. A checagem de repetição roda numa
 * transação: webhook e sincronização podem trazer o mesmo status ao mesmo
 * tempo, e só um deles pode disparar e-mail, push e linha na timeline.
 * Retorna true se o status foi aplicado.
 */
export async function applyUberStatus(
  orderRef: DocRef,
  deliveryId: string,
  uberStatus: string,
  extra: { trackingUrl?: string; dropoffEta?: string; courier?: CourierInfo | null; returnId?: string } = {},
): Promise<boolean> {
  const before = await adminDb.runTransaction(async tx => {
    const costsDocRef = costsRef(orderRef);
    // Custos só para a volta do pacote, que guarda quanto a ida tinha custado.
    const [snap, costsSnap] = await Promise.all([
      tx.get(orderRef),
      uberStatus === 'returned' && extra.returnId ? tx.get(costsDocRef) : null,
    ]);
    const order = snap.data();
    if (!order) return null;
    // Corrida antiga (cancelada e redespachada): ignora.
    if (order.delivery?.uberDirectDeliveryId !== deliveryId) return null;

    const newStatus = STATUS_MAP[uberStatus] ?? order.status;

    // Não regride de "delivered"
    if (order.status === 'delivered' && newStatus !== 'delivered') return null;

    // Pedido cancelado no painel fica cancelado: o "canceled" que a Uber
    // manda depois virava "preparing", o pedido voltava pra lista de ativos
    // e podia ser despachado de novo com o estoque já devolvido.
    if (order.status === 'cancelled') return null;

    // Reenvio do mesmo status (a Uber reenvia em caso de timeout) ou
    // "entregue" que chega depois do cliente já ter confirmado: antes
    // repetia e-mail, push, notificação e linha na timeline.
    if (uberStatus === order.delivery?.uberLastStatus) return null;
    // Webhook atrasado: com o pacote já com o entregador, um "pending",
    // "pickup" ou "pickup_complete" que chega fora de ordem voltava o
    // andamento e repetia o e-mail de "saiu para entrega" ao cliente.
    if (isRegression(order.delivery?.uberLastStatus, uberStatus)) return null;
    if (order.status === 'delivered' && uberStatus === 'delivered') {
      // Cliente confirmou antes da Uber: sem avisos repetidos, mas o
      // comprovante da entrega ainda é guardado.
      tx.update(orderRef, { 'delivery.uberLastStatus': uberStatus, 'delivery.proofPending': true });
      return 'proof' as const;
    }

    const update: Record<string, unknown> = {
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineOnOrder(tx, orderRef, {
        status: newStatus,
        at: new Date().toISOString(),
        note: STATUS_NOTE[uberStatus] ?? `Uber Direct: ${uberStatus}`,
      }),
      'delivery.uberLastStatus': uberStatus,
    };

    if (newStatus !== order.status) update.status = newStatus;
    if (extra.trackingUrl) update['delivery.trackingUrl'] = extra.trackingUrl;
    if (extra.dropoffEta) update['delivery.dropoffEta'] = extra.dropoffEta;
    if (uberStatus === 'delivered') {
      update['delivery.deliveredAt'] = FieldValue.serverTimestamp();
      // Foto e assinatura da entrega vão para o nosso Storage (lib/shipping/uberProof.ts).
      update['delivery.proofPending'] = true;
    }
    // Preenche o entregador se vier junto (nem sempre vem).
    if (extra.courier?.name) update['delivery.courierName'] = extra.courier.name;
    if (extra.courier?.img_href) update['delivery.courierPhoto'] = extra.courier.img_href;
    if (extra.courier?.vehicle_type) update['delivery.courierVehicle'] = extra.courier.vehicle_type;

    if (uberStatus === 'canceled' || uberStatus === 'returned') {
      // Corrida cancelada ainda pode render reembolso (entregador cancelou):
      // o id fica guardado para o pedido de reembolso do painel.
      if (uberStatus === 'canceled') {
        tx.set(
          costsDocRef,
          { uberCanceledRides: FieldValue.arrayUnion({ id: deliveryId, at: new Date().toISOString() }) },
          { merge: true },
        );
      }
      // Volta para a transportadora que o cliente escolheu, como no
      // cancelamento pelo painel (api/delivery). Null deixava a página do
      // pedido e o painel sem transportadora até o novo despacho.
      update['delivery.carrier'] = order.selectedShipping?.carrier ?? null;
      update['delivery.uberDirectDeliveryId'] = null;
      // Próximo despacho usa uma chave nova (a mesma devolveria esta corrida).
      update['delivery.uberAttempts'] = FieldValue.increment(1);
      // Entregador, rota e último status da corrida não passam para a próxima.
      Object.assign(update, clearUberRide());
    }

    // Ninguém recebeu: a Uber cria outra corrida (ret_...) para trazer o
    // pacote de volta. Ela é acompanhada até chegar na loja.
    if (uberStatus === 'returned' && extra.returnId) {
      update['delivery.uberReturn'] = {
        id: extra.returnId,
        fromDeliveryId: deliveryId,
        status: 'pending',
        startedAt: new Date().toISOString(),
      };
      const outbound = withInternalCosts(
        order.delivery,
        costsSnap?.data() as InternalCosts | undefined,
      ).shippingCostCents;
      tx.set(
        costsDocRef,
        { uberReturnFees: { [extra.returnId]: { fromShippingCostCents: Number(outbound) || 0 } } },
        { merge: true },
      );
    }

    tx.update(orderRef, update);
    return { order, newStatus };
  });
  if (before === 'proof') {
    await saveUberProof(orderRef);
    await reconcileUberFees(orderRef);
    return false;
  }
  if (!before) return false;

  const { order, newStatus } = before;
  console.log(`[uber] ${orderRef.id}: ${uberStatus} -> ${newStatus}`);

  if (uberStatus === 'pickup') {
    await ensureRoutePoints(orderRef, order, { vehicleType: extra.courier?.vehicle_type });
  }
  if (uberStatus === 'delivered') {
    await saveUberProof(orderRef);
    await reconcileUberFees(orderRef);
  }

  const pushBuilder = PUSH_ON_STATUS.get(uberStatus);
  if (typeof pushBuilder === 'function') {
    const items = (order.items ?? []) as Array<{ productName: string; quantity: number }>;
    const { title, body } = pushBuilder(summarizeOrderItems(items));
    // Best-effort, notifySeller nunca lança, só loga falha internamente.
    await notifySeller({
      title,
      body,
      url: `/painel/pedidos/${orderRef.id}`,
      data: { orderId: orderRef.id, event: `uber_${uberStatus}` },
    });
    await notifyInApp({
      type: IN_APP_TYPE.get(uberStatus) ?? 'uber_problem',
      message: `${title}: ${body}`,
      orderId: orderRef.id,
      url: `/painel/pedidos/${orderRef.id}`,
    });
  }

  // Cliente só precisa saber quando sai pra entrega, chega, ou dá problema;
  // "pending"/"pickup"/"dropoff" ainda estão dentro do fluxo esperado.
  if (
    uberStatus === 'pickup_complete' ||
    uberStatus === 'delivered' ||
    uberStatus === 'canceled' ||
    uberStatus === 'returned'
  ) {
    await notifyCustomerDeliveryStatus(
      orderRef.id,
      order as { userId?: string; customerName?: string; customerEmail?: string; delivery?: { pin?: string } },
      uberStatus,
    );
  }
  return true;
}

/** Dados do entregador, posição ao vivo e ETAs. */
export function courierUpdate(
  courier: CourierInfo | null | undefined,
  location: { lat?: number; lng?: number } | null | undefined,
  etas: { pickupEta?: string; dropoffEta?: string },
): Record<string, unknown> {
  const update: Record<string, unknown> = {};
  if (courier?.name) update['delivery.courierName'] = courier.name;
  if (courier?.phone_number) update['delivery.courierPhone'] = courier.phone_number;
  if (courier?.img_href) update['delivery.courierPhoto'] = courier.img_href;
  if (courier?.vehicle_type) update['delivery.courierVehicle'] = courier.vehicle_type;
  // Carro, cor e placa, como no app da Uber (nem toda conta/veículo manda).
  const make = text(courier?.vehicle_make),
    model = text(courier?.vehicle_model);
  const color = text(courier?.vehicle_color, 30),
    plate = text(courier?.vehicle_license_plate, 12);
  if (make || model) update['delivery.courierCar'] = [make, model].filter(Boolean).join(' ');
  if (color) update['delivery.courierCarColor'] = color;
  if (plate) update['delivery.courierPlate'] = plate.toUpperCase();
  // Ligação da loja ao entregador: fica fora do pedido (gravarLigacaoEntregador).
  // Recado do entregador sobre onde parou: texto livre, guardado curto.
  const spot = text(courier?.unmarked_location_description, 200);
  if (spot) update['delivery.courierSpot'] = spot;
  const rating = Number(courier?.rating);
  if (Number.isFinite(rating) && rating > 0 && rating <= 5) {
    update['delivery.courierRating'] = Math.round(rating * 10) / 10;
  }
  if (isCoord(location)) {
    update['delivery.courierLat'] = location.lat;
    update['delivery.courierLng'] = location.lng;
    update['delivery.courierLocationAt'] = new Date().toISOString();
  }
  if (etas.dropoffEta) update['delivery.dropoffEta'] = etas.dropoffEta;
  if (etas.pickupEta) update['delivery.pickupEta'] = etas.pickupEta;
  return update;
}

/**
 * Número anônimo da Uber + código que liga a loja ao entregador. O cliente
 * não usa (liga pelo telefone mascarado), então fica em interno/custos.
 */
function courierCall(
  courier: CourierInfo | null | undefined,
  deliveryId: string,
): NonNullable<InternalCosts['courierCall']> | null {
  const phone = text(courier?.public_phone_info?.phone_number, 20);
  const pin = text(courier?.public_phone_info?.pin_code, 12);
  if (!phone || !/^\+?\d{8,15}$/.test(phone)) return null;
  return { deliveryId, phone, ...(pin && /^\d{4,12}$/.test(pin) ? { pin } : {}) };
}

/** Grava a ligação da corrida atual, só quando muda (melhor esforço). */
export async function saveCourierCall(
  orderRef: DocRef,
  courier: CourierInfo | null | undefined,
  deliveryId: string,
): Promise<void> {
  const call = courierCall(courier, deliveryId);
  if (!call) return;
  try {
    const ref = costsRef(orderRef);
    const cur = (await ref.get()).get('courierCall') as InternalCosts['courierCall'] | undefined;
    if (cur?.deliveryId === call.deliveryId && cur.phone === call.phone && cur.pin === call.pin) return;
    await ref.set({ courierCall: call }, { mergeFields: ['courierCall'] });
  } catch (err) {
    console.warn('[uber] falha ao gravar a ligação do entregador:', err);
  }
}

/**
 * Consulta a corrida na Uber e atualiza o pedido. Retorna o status da Uber,
 * ou null se o pedido não tem corrida Uber ativa.
 */
export async function syncUberDelivery(orderId: string): Promise<string | null> {
  const orderRef = adminDb.collection('orders').doc(orderId);
  const snap = await orderRef.get();
  const order = snap.data();
  const deliveryId = order?.delivery?.uberDirectDeliveryId as string | undefined;
  if (!order || order.delivery?.carrier !== 'uber_direct' || !deliveryId) return null;
  if (order.status === 'delivered' || order.status === 'cancelled') return null;

  const d = await uberGetDelivery(deliveryId, !!order.delivery?.uberSandbox);
  const status = d.status ?? '';

  if (status && status !== order.delivery?.uberLastStatus) {
    await applyUberStatus(orderRef, deliveryId, status, {
      trackingUrl: d.tracking_url,
      dropoffEta: d.dropoff_eta,
      courier: d.courier,
      returnId: uberReturnId(d),
    });
  }

  if (ACTIVE_STATUSES.has(status)) {
    const update = courierUpdate(d.courier, d.courier?.location, {
      pickupEta: d.pickup_eta,
      dropoffEta: d.dropoff_eta,
    });
    if (d.tracking_url && d.tracking_url !== order.delivery?.trackingUrl) {
      update['delivery.trackingUrl'] = d.tracking_url;
    }
    const pin = uberPincode(d);
    if (pin && pin !== order.delivery?.pin) update['delivery.pin'] = pin;
    // Pinos da loja e do cliente exatamente onde a Uber vai coletar e entregar.
    if (isCoord(d.pickup?.location) && !order.delivery?.pickupPoint) {
      update['delivery.pickupPoint'] = { lat: d.pickup.location.lat, lng: d.pickup.location.lng };
    }
    if (isCoord(d.dropoff?.location) && !order.delivery?.dropoffPoint) {
      update['delivery.dropoffPoint'] = { lat: d.dropoff.location.lat, lng: d.dropoff.location.lng };
    }
    await saveCourierCall(orderRef, d.courier, deliveryId);
    if (Object.keys(update).length) {
      // Só grava se a corrida ainda é a mesma (pode ter sido cancelada nesse meio-tempo).
      await adminDb.runTransaction(async tx => {
        const cur = (await tx.get(orderRef)).data();
        if (cur?.delivery?.uberDirectDeliveryId === deliveryId) tx.update(orderRef, update);
      });
    }
    await ensureRoutePoints(orderRef, order, {
      vehicleType: d.courier?.vehicle_type,
      pickup: d.pickup?.location as RoutePoint | undefined,
      dropoff: d.dropoff?.location as RoutePoint | undefined,
    });
  }
  return status || null;
}

const cents = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);

/** Reembolso que a Uber registrou na corrida (event.refund_request), já resumido. */
interface UberRefund {
  id: string;
  at: string;
  currency?: string;
  /** O que a Uber devolve para a loja (frete e itens), em centavos. */
  uberCents: number;
  /** O que fica por conta da loja devolver ao cliente, em centavos. */
  partnerCents: number;
  reasons: Array<{ reason: string; faultOf?: string; items: string[] }>;
}

export function parseUberRefund(data: Record<string, unknown> | undefined): UberRefund | null {
  const id = typeof data?.id === 'string' ? data.id.slice(0, 80) : '';
  if (!id) return null;
  const rows = Array.isArray(data?.refund_order_items)
    ? (data.refund_order_items as Array<Record<string, unknown>>)
    : [];
  return {
    id,
    at: typeof data?.created_at === 'string' ? data.created_at.slice(0, 40) : new Date().toISOString(),
    ...(typeof data?.currency_code === 'string' ? { currency: data.currency_code.slice(0, 3) } : {}),
    uberCents: cents(data?.total_uber_refund),
    partnerCents: cents(data?.total_partner_refund),
    reasons: rows.slice(0, 20).map(r => ({
      reason: text(r?.reason, 60) ?? 'desconhecido',
      ...(text(r?.party_at_fault, 30) ? { faultOf: text(r?.party_at_fault, 30) } : {}),
      items: (Array.isArray(r?.refund_items) ? (r.refund_items as Array<{ name?: unknown; quantity?: unknown }>) : [])
        .slice(0, 20)
        .map(i => `${cents(i?.quantity) || 1}x ${text(i?.name, 80) ?? 'item'}`),
    })),
  };
}

/**
 * Guarda no pedido o reembolso que a Uber registrou (item danificado,
 * extraviado...) e avisa a equipe, uma vez por reembolso. Devolve true se
 * era novo.
 */
export async function recordUberRefund(orderRef: DocRef, data: Record<string, unknown> | undefined): Promise<boolean> {
  const refund = parseUberRefund(data);
  if (!refund) return false;
  const costsDocRef = costsRef(orderRef);
  const fresh = await adminDb.runTransaction(async tx => {
    const [orderSnap, costsSnap] = await Promise.all([tx.get(orderRef), tx.get(costsDocRef)]);
    const order = orderSnap.data();
    if (!order) return false;
    const saved = costsSnap.data() as InternalCosts | undefined;
    // Pedido antigo pode ter reembolsos no próprio pedido: confere os dois.
    if (
      (withInternalCosts(order.delivery as Order['delivery'] | undefined, saved).uberRefunds ?? []).some(
        r => r.id === refund.id,
      )
    ) {
      return false;
    }
    tx.set(costsDocRef, { uberRefunds: [...(saved?.uberRefunds ?? []), refund].slice(-10) }, { merge: true });
    return true;
  });
  if (!fresh) return false;

  const why = refund.reasons.map(r => r.reason).join(', ') || 'sem motivo informado';
  const title = 'Reembolso registrado pela Uber ⚠️';
  const body =
    `Pedido ${orderRef.id.slice(0, 8)}: ${why}. Uber devolve ${formatCurrency(refund.uberCents)}` +
    (refund.partnerCents ? `, loja devolve ${formatCurrency(refund.partnerCents)} ao cliente.` : '.');
  await notifySeller({
    title,
    body,
    url: `/painel/pedidos/${orderRef.id}`,
    data: { orderId: orderRef.id, event: 'uber_refund' },
  });
  await notifyInApp({
    type: 'uber_problem',
    message: `${title}: ${body}`,
    orderId: orderRef.id,
    url: `/painel/pedidos/${orderRef.id}`,
  });
  return true;
}

/**
 * A Uber marca courier_imminent quando o entregador está a 1 minuto da loja
 * (status pickup) ou do cliente (status dropoff). Guarda a hora no pedido e,
 * na loja, avisa a equipe para deixar o pacote na porta. Uma vez por corrida
 * e por parada. Devolve true se era novo.
 */
export async function markCourierImminent(orderRef: DocRef, deliveryId: string, uberStatus: string): Promise<boolean> {
  const field = uberStatus === 'pickup' ? 'pickupImminentAt' : uberStatus === 'dropoff' ? 'dropoffImminentAt' : null;
  if (!field) return false;
  const order = await adminDb.runTransaction(async tx => {
    const cur = (await tx.get(orderRef)).data();
    if (!cur || cur.delivery?.uberDirectDeliveryId !== deliveryId || cur.delivery?.[field]) return null;
    if (cur.status === 'delivered' || cur.status === 'cancelled') return null;
    tx.update(orderRef, { [`delivery.${field}`]: new Date().toISOString() });
    return cur;
  });
  if (!order) return false;
  if (field === 'pickupImminentAt') {
    const items = summarizeOrderItems((order.items ?? []) as Array<{ productName: string; quantity: number }>);
    const title = 'Motoboy chegando na loja 🛵';
    const body = `Falta 1 minuto. Deixa pronto: ${items}`;
    await notifySeller({
      title,
      body,
      url: `/painel/pedidos/${orderRef.id}`,
      data: { orderId: orderRef.id, event: 'uber_pickup_imminent' },
    });
  }
  return true;
}

const RETURN_NOTE: Record<string, string> = {
  pickup: 'Volta do pacote: entregador indo buscar com o cliente',
  pickup_complete: 'Volta do pacote: entregador pegou o pacote',
  dropoff: 'Volta do pacote: a caminho da loja',
  delivered: 'Pacote de volta na loja (Uber Direct)',
  canceled: 'Volta do pacote cancelada pela Uber',
};

/**
 * Andamento da corrida de volta (ret_...). Grava o status no pedido, uma vez
 * por status, e avisa a equipe quando o pacote chega na loja ou quando a volta
 * é cancelada (aí é preciso falar com a Uber). Devolve true se aplicou.
 */
export async function applyUberReturnStatus(
  orderRef: DocRef,
  returnId: string,
  uberStatus: string,
  trackingUrl?: string,
): Promise<boolean> {
  if (!Object.hasOwn(RETURN_NOTE, uberStatus)) return false;
  const order = await adminDb.runTransaction(async tx => {
    const cur = (await tx.get(orderRef)).data();
    const ret = cur?.delivery?.uberReturn;
    if (!cur || ret?.id !== returnId || ret.status === uberStatus || ret.status === 'delivered') return null;
    const update: Record<string, unknown> = {
      'delivery.uberReturn.status': uberStatus,
      'delivery.uberReturn.updatedAt': new Date().toISOString(),
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineOnOrder(tx, orderRef, {
        status: cur.status,
        at: new Date().toISOString(),
        note: RETURN_NOTE[uberStatus],
      }),
    };
    if (trackingUrl && /^https:\/\//.test(trackingUrl)) {
      update['delivery.uberReturn.trackingUrl'] = trackingUrl.slice(0, 300);
    }
    if (uberStatus === 'delivered') update['delivery.uberReturn.deliveredAt'] = new Date().toISOString();
    tx.update(orderRef, update);
    return cur;
  });
  if (!order) return false;

  if (uberStatus === 'delivered' || uberStatus === 'canceled') {
    const items = summarizeOrderItems((order.items ?? []) as Array<{ productName: string; quantity: number }>);
    const title = uberStatus === 'delivered' ? 'Pacote voltou para a loja 📦' : 'Volta do pacote cancelada ⚠️';
    const body =
      uberStatus === 'delivered'
        ? `${items} chegou de volta. Combine uma nova entrega com o cliente.`
        : `A Uber cancelou a volta de ${items}. Fale com o suporte da Uber para saber onde está o pacote.`;
    await notifySeller({
      title,
      body,
      url: `/painel/pedidos/${orderRef.id}`,
      data: { orderId: orderRef.id, event: `uber_return_${uberStatus}` },
    });
    await notifyInApp({
      type: 'uber_problem',
      message: `${title}: ${body}`,
      orderId: orderRef.id,
      url: `/painel/pedidos/${orderRef.id}`,
    });
  }
  if (uberStatus === 'delivered') await reconcileUberFees(orderRef);
  return true;
}

/**
 * Custo final da Uber. A corrida é cotada no despacho, mas o valor cobrado
 * pode mudar (espera, volta do pacote). Depois de concluída, lê o "fee" da
 * corrida e da volta e acerta a diferença no caixa de frete, uma vez cada.
 * Best-effort, nunca lança.
 */
export async function reconcileUberFees(orderRef: DocRef): Promise<void> {
  try {
    const costsDocRef = costsRef(orderRef);
    const [orderSnap, costsSnap] = await Promise.all([orderRef.get(), costsDocRef.get()]);
    const d = withInternalCosts(orderSnap.data()?.delivery, costsSnap.data() as InternalCosts | undefined);
    const sandbox = !!d.uberSandbox;
    const update: Record<string, unknown> = {};
    let extraSpent = 0;

    // Corrida entregue: uma conferência por corrida.
    const mainId = d.uberDirectDeliveryId as string | undefined;
    if (mainId && d.uberFeeCheckedFor !== mainId && d.uberLastStatus === 'delivered') {
      const main = await uberGetDelivery(mainId, sandbox);
      if (main.status === 'delivered' && typeof main.fee === 'number' && main.fee >= 0) {
        update.uberFinalFeeCents = main.fee;
        update.uberFeeCheckedFor = mainId;
        extraSpent += main.fee - (Number(d.shippingCostCents) || 0);
      }
    }
    // Volta do pacote concluída: a ida (devolvida) e a volta, uma vez.
    const ret = d.uberReturn;
    const returnFees: { feeCents?: number; fromFeeCents?: number } = {};
    if (ret?.id && ret.status === 'delivered' && typeof ret.feeCents !== 'number') {
      const back = await uberGetDelivery(ret.id, sandbox);
      if (typeof back.fee === 'number' && back.fee >= 0) {
        returnFees.feeCents = back.fee;
        extraSpent += back.fee;
        if (ret.fromDeliveryId) {
          const first = await uberGetDelivery(ret.fromDeliveryId, sandbox).catch(() => null);
          if (typeof first?.fee === 'number' && first.fee >= 0) {
            returnFees.fromFeeCents = first.fee;
            extraSpent += first.fee - (Number(ret.fromShippingCostCents) || 0);
          }
        }
      }
    }
    if (ret?.id && returnFees.feeCents !== undefined) update.uberReturnFees = { [ret.id]: returnFees };
    if (!Object.keys(update).length) return;
    // Webhook e sincronização podem rodar juntos: só grava (e soma no caixa)
    // quem ainda encontra a corrida sem conferência.
    const claimed = await adminDb.runTransaction(async tx => {
      const [o, c] = await Promise.all([tx.get(orderRef), tx.get(costsDocRef)]);
      const cur = withInternalCosts(o.data()?.delivery, c.data() as InternalCosts | undefined);
      if ('uberFeeCheckedFor' in update && cur.uberFeeCheckedFor === mainId) return false;
      if (
        'uberReturnFees' in update &&
        (cur.uberReturn?.id !== ret?.id || typeof cur.uberReturn?.feeCents === 'number')
      ) {
        return false;
      }
      // Custos ficam fora do pedido, que o cliente lê (lib/orders/custosInternos.ts).
      tx.set(costsDocRef, update, { merge: true });
      return true;
    });
    if (claimed && extraSpent !== 0) await recordShippingSpent(extraSpent);
  } catch (err) {
    console.warn(`[uber] custo final de ${orderRef.id} não conferido (best-effort):`, err);
  }
}
