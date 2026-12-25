/**
 * src/lib/shipping/uberCost.ts
 * Conta do custo da Uber num pedido, sem acesso ao banco: usada pelo caixa
 * de frete (lib/shipping/shippingLedger.ts) e pelo cartão de custo do painel.
 */

export interface UberCostFields {
  shippingCostCents?: number;
  uberDirectDeliveryId?: string | null;
  uberFinalFeeCents?: number;
  uberReturn?: { fromDeliveryId?: string; fromShippingCostCents?: number; fromFeeCents?: number; feeCents?: number };
}

const cents = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : undefined;

/**
 * Quanto a Uber cobrou no pedido: o valor final de cada corrida quando já
 * conferido (lib/shipping/uberDeliverySync.ts, reconcileUberFees), senão o cotado.
 * Outras transportadoras não têm esses campos e ficam com o cotado.
 * Pacote devolvido e entregue de novo: soma a ida que voltou, a volta e a
 * nova corrida. Sem novo despacho, o cotado gravado ainda é o da ida.
 */
export function uberSpentCents(d: UberCostFields): number {
  const quoted = cents(d.shippingCostCents) ?? 0;
  const ret = d.uberReturn;
  if (!ret?.fromDeliveryId) return cents(d.uberFinalFeeCents) ?? quoted;
  const first = cents(ret.fromFeeCents) ?? cents(ret.fromShippingCostCents) ?? 0;
  const back = cents(ret.feeCents) ?? 0;
  const redispatched = !!d.uberDirectDeliveryId && d.uberDirectDeliveryId !== ret.fromDeliveryId;
  return first + back + (redispatched ? (cents(d.uberFinalFeeCents) ?? quoted) : 0);
}
