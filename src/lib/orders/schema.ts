import { z } from 'zod';

/** POST /api/orders/[orderId]/mark-paid-manually */
export const markPaidManuallySchema = z.object({
  // Como o cliente pagou de fato: obrigatório, fica registrado no pedido e
  // no timeline pra auditoria (ex: "Dinheiro na retirada", "Transferência
  // direto pro vendedor", "Pago fiado, combinado por WhatsApp").
  note: z.string().trim().min(3).max(300),
  // PIX expirado sem estoque livre: o vendedor já viu o aviso e confirmou
  // que quer seguir mesmo deixando o estoque negativo.
  force: z.boolean().optional(),
});

/** POST /api/orders/[orderId]/refund */
export const refundSchema = z.object({ reason: z.string().trim().max(300).optional() });

/** POST /api/orders/[orderId]/refund-duplicate */
export const refundDuplicateSchema = z.object({ chargeId: z.string().regex(/^[\w-]{1,100}$/) });

/** POST /api/orders/[orderId]/mark-refunded */
export const markRefundedSchema = z.object({
  note: z.string().trim().max(300).optional(),
});

/** POST /api/orders/[orderId]/tracking-code */
export const trackingCodeSchema = z.object({
  trackingCode: z.string().trim().min(1).max(60),
});

/** POST /api/painel/pedidos/[orderId]/fraud-signals */
export const fraudSignalsActionSchema = z.object({ action: z.enum(['release', 'reassess']) });
