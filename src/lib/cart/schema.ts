import { z } from 'zod';

import { CHAT_TEXT_MAX } from '@/lib/cart/constants';

const id = z.string().min(1).max(120);
/** POST /api/cart/shared/[token]: alteração de quem abriu o link "Montar junto". */
export const sharedCartChangeSchema = z.object({
  by: z.string().trim().max(24).optional(),
  // Id aleatório do navegador, pra lista de quem está online.
  viewer: z
    .string()
    .regex(/^[A-Za-z0-9]{8,24}$/)
    .optional(),
  change: z.discriminatedUnion('op', [
    // Abriu o link: a sessão entra na lista de quem lê o carrinho ao vivo.
    z.object({ op: z.literal('join') }),
    z.object({ op: z.literal('ping') }),
    z.object({ op: z.literal('like'), sku: id }),
    z.object({ op: z.literal('msg'), text: z.string().trim().min(1).max(CHAT_TEXT_MAX) }),
    z.object({
      op: z.literal('add'),
      productId: id,
      variantId: id,
      swapSku: id.nullable().optional(),
      quantity: z.number().int().min(1).max(20).optional(),
    }),
    z.object({ op: z.literal('qty'), line: z.string().min(1).max(300), quantity: z.number().int() }),
    z.object({ op: z.literal('swap'), line: z.string().min(1).max(300), swapSku: id.nullable() }),
  ]),
});
