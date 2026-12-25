import { z } from 'zod';

const unique = (keys: string[]) => new Set(keys).size === keys.length;

/**
 * Peças devolvidas, uma linha por SKU. Repetir o SKU fazia cada linha ser
 * limitada sozinha à quantidade comprada: quem comprou 1 pedia a devolução
 * (e o estorno) de 2.
 */
export const returnedSchema = z
  .array(
    z.object({
      sku: z.string().min(1).max(120),
      quantity: z.number().int().min(1).max(50),
    }),
  )
  .min(1)
  .max(30)
  .refine(list => unique(list.map(i => i.sku)), 'Peça repetida na lista.');

/** Peças novas da troca, uma por peça devolvida. */
export const newItemsSchema = z
  .array(
    z.object({
      /** SKU da peça devolvida que esta substitui. */
      no: z.string().min(1).max(120),
      productId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
      variantId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
      quantity: z.number().int().min(1).max(50),
    }),
  )
  .min(1)
  .max(30)
  .refine(list => unique(list.map(n => n.no)), 'Escolha uma peça nova por peça devolvida.');
