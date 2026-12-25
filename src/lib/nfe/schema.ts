import { z } from 'zod';

/** POST /api/orders/[orderId]/nfe */
export const nfeActionSchema = z.object({
  action: z.enum(['emit', 'sync', 'cancel', 'inutilizar']),
  environment: z.enum(['producao', 'homologacao']),
  justificativa: z.string().trim().max(255).optional(),
});

/** POST /api/orders/[orderId]/nfe-devolucao */
export const nfeDevolucaoSchema = z.object({
  devolucao: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
  environment: z.enum(['producao', 'homologacao']).optional(),
});
