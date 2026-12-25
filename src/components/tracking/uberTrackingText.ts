import { courierCarColor } from '@/lib/shipping/carriers';
import { TIME_ZONE } from '@/lib/utils/format';
import type { Order } from '@/types';

import type { DeliveryPhase } from './LiveDeliveryMap';

// Textos e dados derivados do acompanhamento da corrida da Uber (UberTracking).

type Audience = 'cliente' | 'loja';

export type Delivery = Order['delivery'];

/** Fase da corrida a partir do último status da Uber. */
export function uberPhase(d: Delivery): DeliveryPhase {
  const s = d.uberLastStatus;
  if (s === 'pickup_complete' || s === 'dropoff') return 'to_customer';
  if (s === 'pickup' || d.courierName) return 'to_store';
  return 'searching';
}

// Barra de 5 partes como a da Uber: procurando, indo à loja, coletado,
// a caminho, entregue. A parte atual fica pulsando.
export function progressStep(d: Delivery): number {
  switch (d.uberLastStatus) {
    case 'pickup':
      return 1;
    case 'pickup_complete':
      return 2;
    case 'dropoff':
      return 3;
    case 'delivered':
      return 5;
    default:
      return d.courierName ? 1 : 0;
  }
}

const hhmm = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE });

/** Título da etapa, como no app da Uber. */
export function trackingTitle(
  delivery: Delivery,
  phase: DeliveryPhase,
  audience: Audience,
  minutes: number | null,
): string {
  if (phase === 'searching') return 'Procurando entregador…';
  if (phase === 'to_store') return audience === 'loja' ? 'Entregador a caminho da loja' : 'Retirando seu pedido…';
  if (audience === 'cliente' && delivery.dropoffImminentAt) return 'Seu pedido está chegando';
  if (minutes !== null && minutes <= 2) return 'Chegando…';
  return audience === 'loja' ? 'A caminho do cliente' : 'A caminho';
}

/** Linha do horário de chegada (etaIso só quando é uma data válida). */
export function etaText(
  etaIso: string | null,
  phase: DeliveryPhase,
  audience: Audience,
  minutes: number | null,
): string | null {
  if (!etaIso) return phase === 'searching' ? 'Costuma levar poucos minutos' : null;
  const label = audience === 'loja' && phase === 'to_store' ? 'Chegada na loja' : 'Chegada';
  const left = minutes !== null && phase === 'to_customer' && minutes > 2 ? ` · ${minutes} min` : '';
  return `${label}: ${hhmm(etaIso)}${left}`;
}

/** Veículo do entregador: cor, tipo e o nome que aparece ("Onix Prata"). */
export function vehicleInfo(delivery: Delivery) {
  const color = courierCarColor(delivery.courierCarColor);
  const vehicle = (delivery.courierVehicle ?? 'car').toLowerCase();
  const isMotorcycle = ['motorcycle', 'scooter', 'moto'].includes(vehicle);
  const isCar = !isMotorcycle && !['bicycle', 'walker'].includes(vehicle);
  // A moto: concorda a cor no feminino ("Vermelha", "Branca").
  const colorLabel =
    color && isMotorcycle && /o$/.test(color.label) && color.label !== 'Vinho'
      ? color.label.replace(/o$/, 'a')
      : color?.label;
  const carName = [delivery.courierCar, colorLabel].filter(Boolean).join(' ');
  return { color, isMotorcycle, isCar, carName };
}

// A Uber avisa quando o entregador está a 1 minuto (courier_imminent): da
// loja, para a equipe, e do cliente, para quem vai receber.
export function nearText(delivery: Delivery, phase: DeliveryPhase, audience: Audience): string | null {
  if (audience === 'loja') {
    return phase === 'to_store' && !!delivery.pickupImminentAt ? 'Motoboy chegando na loja · 1 min' : null;
  }
  return phase === 'to_customer' && !!delivery.dropoffImminentAt ? 'O entregador está a 1 minuto' : null;
}

// Ligação da loja: número anônimo da Uber, que pede um código para chegar
// ao entregador. A vírgula no tel: faz o celular digitar o código sozinho.
export function callInfo(delivery: Delivery, audience: Audience) {
  const callPin =
    audience === 'loja' && delivery.courierCallPhone && delivery.courierCallPin ? delivery.courierCallPin : null;
  const callPhone = callPin ? delivery.courierCallPhone! : delivery.courierPhone;
  const callHref = callPhone ? `tel:${callPhone.replace(/[^\d+]/g, '')}${callPin ? `,${callPin}` : ''}` : null;
  return { callPin, callPhone, callHref };
}
