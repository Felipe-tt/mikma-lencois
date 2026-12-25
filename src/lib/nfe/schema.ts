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

/** POST /api/painel/nfe: .pfx de A1 tem poucos KB; 100 KB em base64 cobre com folga. */
export const nfeCertificateSchema = z.object({
  pfxBase64: z
    .string()
    .min(100)
    .max(140_000)
    .regex(/^[A-Za-z0-9+/=]+$/),
  password: z.string().min(1).max(200),
});

/** POST /api/painel/nfe/contabilidade */
export const contabilidadeSchema = z.object({
  email: z.string().trim().toLowerCase().max(200).optional(),
  enviar: z.literal(true).optional(),
});

/** POST /api/nfe/aliquotas: tela da contabilidade (link do e-mail). */
export const aliquotasSchema = z.object({
  t: z.string().min(1).max(100),
  ibs: z.string().max(10).optional(),
  cbs: z.string().max(10).optional(),
});
