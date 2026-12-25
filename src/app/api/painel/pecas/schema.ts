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
