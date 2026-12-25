import { z } from 'zod';

import { devolvidosSchema, novosSchema } from '@/lib/returns/novosSchema';

/** POST /api/orders/[orderId]/troca */
export const trocaRequestSchema = z.object({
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
  novos: novosSchema.optional(),
  items: devolvidosSchema,
});

/** POST /api/orders/[orderId]/troca/cotacao */
export const trocaCotacaoSchema = z.object({
  defeito: z.boolean().optional(),
  items: devolvidosSchema,
  novos: novosSchema,
});

/** POST /api/painel/trocas/[returnId]/estorno */
export const returnRefundSchema = z.object({ modo: z.enum(['abacatepay', 'fora']) });
