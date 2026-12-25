/**
 * Campos da corrida da Uber que precisam ser limpos quando ela acaba sem
 * entrega (cancelada pela Uber, devolvida ou cancelada no painel). Se algum
 * fica, a próxima corrida herda: entregador e posição da anterior no mapa,
 * e o último status repetido é ignorado como reenvio (o "motoboy a caminho"
 * da corrida nova não chegava).
 */
const CAMPOS = [
  'trackingUrl',
  'dispatchedAt',
  'courierLat',
  'courierLng',
  'routePoints',
  'routeAttemptAt',
  'routeExact',
  'routeAttemptExact',
  'pickupPoint',
  'dropoffPoint',
  'courierName',
  'courierPhone',
  'courierPhoto',
  'courierVehicle',
  'courierCar',
  'courierCarColor',
  'courierPlate',
  'courierRating',
  'courierLocationAt',
  'pickupEta',
  'dropoffEta',
  'uberLastStatus',
  'pickupImminentAt',
  'dropoffImminentAt',
  'courierCallPhone',
  'courierCallPin',
  'pin',
  'pinRequired',
  'courierSpot',
] as const;

/** Atualização (com "delivery.") que zera a corrida encerrada. */
export function limparCorridaUber(): Record<string, null> {
  return Object.fromEntries(CAMPOS.map(f => [`delivery.${f}`, null]));
}
