import { z } from 'zod';

import { lerCodigo } from '@/lib/inventory/pecas';

export const skuSchema = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);

/** Código lido do QR ou digitado, já normalizado (ver lerCodigo). */
export const codigoSchema = z
  .string()
  .max(40)
  .transform((s, ctx) => {
    const c = lerCodigo(s);
    if (!c) ctx.addIssue({ code: 'custom', message: 'Etiqueta inválida' });
    return c ?? '';
  });

/** Até 200 peças por vez: cabe numa transação (máximo de 500 gravações) com folga. */
export const codigosSchema = z
  .array(codigoSchema)
  .min(1)
  .max(200)
  .transform(lista => [...new Set(lista)]);

export const orderIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);

/** POST /api/painel/pecas/entrada */
export const pecasEntradaSchema = z.object({
  sku: skuSchema,
  quantidade: z.number().int().min(1).max(200),
  /** true: etiquetar peças que já estão na loja (não soma no estoque). */
  existente: z.boolean(),
});

/** POST /api/painel/pecas/desfazer e /api/painel/pecas/perdidas */
export const pecasCodigosSchema = z.object({ codigos: codigosSchema });

/** POST /api/painel/pecas/inventario */
export const pecasInventarioSchema = z.object({
  /** Tudo o que foi bipado na prateleira (a loja inteira cabe com folga). */
  codigos: z
    .array(codigoSchema)
    .max(5000)
    .transform(lista => [...new Set(lista)]),
  /** Só essas variações; vazio ou ausente confere a loja toda. */
  skus: z.array(skuSchema).max(300).optional(),
});

/** POST /api/painel/pecas/pedido */
export const pecasPedidoSchema = z.object({
  orderId: orderIdSchema,
  codigo: codigoSchema,
  acao: z.enum(['ligar', 'soltar']),
});

/** POST /api/painel/pecas/saida */
export const pecasSaidaSchema = z.object({
  codigos: codigosSchema,
  motivo: z.enum(['balcao', 'defeito', 'brinde']),
  /** true: a pessoa confirmou dar baixa em peça reservada para pedido. */
  confirmado: z.boolean().optional(),
});
