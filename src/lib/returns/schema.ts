import { z } from 'zod';

import { returnedSchema, newItemsSchema } from '@/lib/returns/newItemsSchema';

/** POST /api/orders/[orderId]/troca */
export const returnRequestSchema = z.object({
  type: z.enum(['troca', 'devolucao']),
  /** Motivo pronto escolhido no pedido (MOTIVOS). */
  motivo: z.string().max(40).optional(),
  /** Texto do cliente: obrigatório só em "Outro...". */
  reason: z.string().trim().max(600),
  /** Defeito: até 90 dias, sem exigir peça sem uso. */
  defeito: z.boolean().optional(),
  /** Troca ou devolução comum: o cliente confirma que não lavou nem usou. */
  semUso: z.boolean().optional(),
  /** Fotos já enviadas pelo navegador para returns/{uid}/ (Storage). */
  fotos: z.array(z.string().max(200)).max(4).optional(),
  /** Por onde as peças voltam: o jeito da entrega (Correios ou Uber) ou a loja. */
  devolverPor: z.enum(['correios', 'uber', 'loja']).optional(),
  /** Troca: a peça que o cliente quer no lugar de cada uma devolvida. */
  novos: newItemsSchema.optional(),
  items: returnedSchema,
});

/** POST /api/orders/[orderId]/troca/cotacao */
export const returnQuoteSchema = z.object({
  defeito: z.boolean().optional(),
  items: returnedSchema,
  novos: newItemsSchema,
});

/** POST /api/painel/trocas/[returnId]/estorno */
export const returnRefundSchema = z.object({ modo: z.enum(['abacatepay', 'fora']) });
