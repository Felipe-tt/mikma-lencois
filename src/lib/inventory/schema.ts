import { z } from 'zod';

import { readCode } from '@/lib/inventory/pieceCodes';

export const skuSchema = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);

/** Código lido do QR ou digitado, já normalizado (ver lerCodigo). */
export const pieceCodeSchema = z
  .string()
  .max(40)
  .transform((s, ctx) => {
    const c = readCode(s);
    if (!c) ctx.addIssue({ code: 'custom', message: 'Etiqueta inválida' });
    return c ?? '';
  });

/** Até 200 peças por vez: cabe numa transação (máximo de 500 gravações) com folga. */
const pieceCodesSchema = z
  .array(pieceCodeSchema)
  .min(1)
  .max(200)
  .transform(list => [...new Set(list)]);

export const orderIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);

/** POST /api/painel/pecas/entrada */
export const pieceInboundSchema = z.object({
  sku: skuSchema,
  quantidade: z.number().int().min(1).max(200),
  /** true: etiquetar peças que já estão na loja (não soma no estoque). */
  existente: z.boolean(),
  /** Gerado na tela e repetido ao tentar de novo: o lote não entra duas vezes. */
  lote: z.uuid().optional(),
});

/** POST /api/painel/pecas/desfazer e /api/painel/pecas/perdidas */
export const pieceCodesBodySchema = z.object({ codigos: pieceCodesSchema });

/** POST /api/painel/pecas/inventario */
export const pieceInventorySchema = z.object({
  /** Tudo o que foi bipado na prateleira (a loja inteira cabe com folga). */
  codigos: z
    .array(pieceCodeSchema)
    .max(5000)
    .transform(list => [...new Set(list)]),
  /** Só essas variações; vazio ou ausente confere a loja toda. */
  skus: z.array(skuSchema).max(300).optional(),
});

/** POST /api/painel/pecas/pedido */
export const pieceOrderSchema = z.object({
  orderId: orderIdSchema,
  codigo: pieceCodeSchema,
  acao: z.enum(['ligar', 'soltar']),
});

/** POST /api/painel/pecas/saida */
export const pieceDispatchSchema = z.object({
  codigos: pieceCodesSchema,
  motivo: z.enum(['balcao', 'defeito', 'brinde']),
  /** O mesmo ao repetir a mesma lista: a baixa já gravada responde como feita. */
  lote: z.uuid().optional(),
  /** true: a pessoa confirmou dar baixa em peça reservada para pedido. */
  confirmado: z.boolean().optional(),
});
