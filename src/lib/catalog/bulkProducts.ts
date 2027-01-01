import { z } from 'zod';

import { sitePriceCents, type SitePriceRule } from '@/lib/catalog/sitePrice';

/**
 * Alteração em massa de produtos no painel: preço da loja física (o do
 * site sai dele pela regra das Configurações), visibilidade e peso.
 * Funções puras; a rota /api/painel/produtos/massa grava.
 */

export const MAX_BULK_PRODUCTS = 300;
/** Até onde o preço muda de uma vez, em %. */
export const PCT_MIN = -90;
export const PCT_MAX = 200;
const MAX_PRICE_CENTS = 100_000_00;

const priceChange = z.discriminatedUnion('mode', [
  // Preço novo da loja física, em centavos.
  z.object({ mode: z.literal('set'), cents: z.number().int().positive().max(MAX_PRICE_CENTS) }),
  // Aumenta ou baixa em %, de -90% a +200%.
  z.object({
    mode: z.literal('pct'),
    pct: z
      .number()
      .min(PCT_MIN)
      .max(PCT_MAX)
      .refine(v => v !== 0),
  }),
  // Soma ou tira um valor fixo, em centavos.
  z.object({
    mode: z.literal('add'),
    cents: z
      .number()
      .int()
      .min(-MAX_PRICE_CENTS)
      .max(MAX_PRICE_CENTS)
      .refine(v => v !== 0),
  }),
]);

export const bulkChangesSchema = z
  .object({
    price: priceChange.optional(),
    active: z.boolean().optional(),
    weightKg: z.number().positive().max(30).optional(),
  })
  .strict()
  .refine(c => c.price !== undefined || c.active !== undefined || c.weightKg !== undefined, 'Nenhuma alteração');

export type BulkChanges = z.infer<typeof bulkChangesSchema>;
export type PriceChange = z.infer<typeof priceChange>;

/** Preço da loja física hoje (produto antigo sem storePrice usa o do site). */
export function currentStorePrice(p: { price?: unknown; storePrice?: unknown }): number {
  return typeof p.storePrice === 'number' && p.storePrice > 0 ? p.storePrice : Number(p.price) || 0;
}

/** Novo preço da loja física, ou null se ficaria inválido (zero, negativo ou acima do teto). */
export function applyPriceChange(storeCents: number, change: PriceChange): number | null {
  let next: number;
  if (change.mode === 'set') next = change.cents;
  else if (change.mode === 'pct') next = Math.round(storeCents * (1 + change.pct / 100));
  else next = storeCents + change.cents;
  return next > 0 && next <= MAX_PRICE_CENTS ? next : null;
}

export interface BulkUpdate {
  storePrice?: number;
  price?: number;
  active?: boolean;
  weightKg?: number;
}

/** O que gravar num produto; `error` quando o preço novo não vale. */
export function bulkUpdateFor(
  product: { price?: unknown; storePrice?: unknown },
  changes: BulkChanges,
  rule: SitePriceRule,
): { update: BulkUpdate } | { error: string } {
  const update: BulkUpdate = {};
  if (changes.price) {
    const store = applyPriceChange(currentStorePrice(product), changes.price);
    if (store === null) return { error: 'o preço ficaria zero, negativo ou alto demais' };
    update.storePrice = store;
    update.price = sitePriceCents(store, rule);
  }
  if (changes.active !== undefined) update.active = changes.active;
  if (changes.weightKg !== undefined) update.weightKg = Math.round(changes.weightKg * 1000) / 1000;
  return { update };
}
