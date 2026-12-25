import { z } from 'zod';

import { UBER_REFUND_REASONS, type UberRefundReason } from '@/lib/shipping/uberRefundReasons';

/** Etiquetas em lote: até 30 pedidos por vez. */
export const ETIQUETAS_MAX = 30;

export const etiquetaOrderIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);

/** POST /api/painel/etiquetas */
export const etiquetasLoteSchema = z.object({
  orderIds: z.array(etiquetaOrderIdSchema).min(1).max(ETIQUETAS_MAX),
  coleta: z.boolean().default(true),
});

/** POST /api/painel/pedidos/[orderId]/etiqueta */
export const etiquetaSchema = z.object({ coleta: z.boolean().default(true) });

/** POST /api/painel/pedidos/[orderId]/uber-reembolso */
export const uberRefundRequestSchema = z.object({
  reason: z.enum(Object.keys(UBER_REFUND_REASONS) as [UberRefundReason, ...UberRefundReason[]]),
  amountCents: z.number().int().min(1).max(10_000_000),
  notes: z.string().trim().max(1000).optional(),
  items: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
  /** Corrida a que o pedido se refere: a atual, ou a devolvida (ida da volta). */
  deliveryId: z
    .string()
    .regex(/^del_[\w-]{4,80}$/)
    .optional(),
});
