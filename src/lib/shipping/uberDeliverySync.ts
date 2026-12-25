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
import { withInternalCosts, costsRef } from '@/lib/orders/internalCosts';
import type { InternalCosts } from '@/lib/orders/types';
import { timelineOnOrder } from '@/lib/orders/writeTimeline';
import { logInfo } from '@/lib/platform/log';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { notifySeller } from '@/lib/push/notifySeller';
import { summarizeOrderItems } from '@/lib/push/summarizeOrderItems';
import { getSettings } from '@/lib/settings/settings';
import { fetchRoute, type RoutePoint } from '@/lib/shipping/routing';
import { geocodeCep } from '@/lib/shipping/shippingPricing';
import { uberGetDelivery, uberPincode, uberReturnId } from '@/lib/shipping/uberDirect';
import { saveUberProof } from '@/lib/shipping/uberProof';
import { clearUberRide } from '@/lib/shipping/uberRideReset';

import { reconcileUberFees } from './uberFees';
import {
  STATUS_MAP,
  STATUS_NOTE,
  PUSH_ON_STATUS,
  IN_APP_TYPE,
  ACTIVE_STATUSES,
  isRegression,
  type CourierInfo,
  text,
  isCoord,
} from './uberStatusMaps';

type DocRef = FirebaseFirestore.DocumentReference;
type DocData = FirebaseFirestore.DocumentData;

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
/** O primeiro ponto com coordenadas válidas (o informado agora, senão o salvo). */
function firstCoord(a?: { lat?: number; lng?: number } | null, b?: { lat?: number; lng?: number } | null) {
  if (isCoord(a)) return a;
  return isCoord(b) ? b : null;
}

export async function ensureRoutePoints(
  orderRef: DocRef,
  orderData: DocData,
  opts: { vehicleType?: string; pickup?: RoutePoint | null; dropoff?: RoutePoint | null } = {},
): Promise<void> {
  const delivery = orderData.delivery ?? {};
  const pickup = firstCoord(opts.pickup, delivery.pickupPoint);
  const dropoff = firstCoord(opts.dropoff, delivery.dropoffPoint);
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
  logInfo(`[uber] ${orderRef.id}: ${uberStatus} -> ${newStatus}`);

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

/**
 * A Uber marca courier_imminent quando o entregador está a 1 minuto da loja
 * (status pickup) ou do cliente (status dropoff). Guarda a hora no pedido e,
 * na loja, avisa a equipe para deixar o pacote na porta. Uma vez por corrida
 * e por parada. Devolve true se era novo.
 */
export async function markCourierImminent(orderRef: DocRef, deliveryId: string, uberStatus: string): Promise<boolean> {
  let field: 'pickupImminentAt' | 'dropoffImminentAt' | null = null;
  if (uberStatus === 'pickup') field = 'pickupImminentAt';
  else if (uberStatus === 'dropoff') field = 'dropoffImminentAt';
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

// Leitura do reembolso da Uber e tabelas de status: em arquivos próprios, os
// mesmos nomes continuam saindo daqui.
export { parseUberRefund, recordUberRefund } from './uberRefunds';
export { applyUberReturnStatus } from './uberReturnSync';
export { reconcileUberFees } from './uberFees';
export { isRegression, type CourierInfo } from './uberStatusMaps';
