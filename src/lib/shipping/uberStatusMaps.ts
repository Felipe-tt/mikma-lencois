// Tabelas de status da Uber Direct e leitura dos dados do entregador.
import 'server-only';

import type { RoutePoint } from '@/lib/shipping/routing';

// Status Uber Direct → status interno do pedido
export const STATUS_MAP: Record<string, string> = {
  pending: 'shipped', // criado, procurando entregador
  pickup: 'shipped', // entregador a caminho da loja
  pickup_complete: 'shipped', // entregador saiu com o pacote
  dropoff: 'shipped', // entregador a caminho do cliente
  delivered: 'delivered',
  canceled: 'preparing', // cancelado: volta para "preparando"
  returned: 'preparing', // devolvido: volta para "preparando"
};

export const STATUS_NOTE: Record<string, string> = {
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
export const PUSH_ON_STATUS = new Map<string, (itemsSummary: string) => { title: string; body: string }>(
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

export const IN_APP_TYPE = new Map<string, 'uber_pickup' | 'uber_delivered' | 'uber_problem'>([
  ['pickup', 'uber_pickup'],
  ['delivered', 'uber_delivered'],
  ['canceled', 'uber_problem'],
  ['returned', 'uber_problem'],
]);

export const ACTIVE_STATUSES = new Set(['pending', 'pickup', 'pickup_complete', 'dropoff']);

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

export const text = (v: unknown, max = 60) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

export function isCoord(p?: { lat?: number; lng?: number } | null): p is RoutePoint {
  return (
    typeof p?.lat === 'number' &&
    typeof p?.lng === 'number' &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    !(p.lat === 0 && p.lng === 0)
  );
}
