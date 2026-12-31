import { z } from 'zod';

import { addressSchema } from '@/lib/platform/security';

export const createPixSchema = z.object({
  address: addressSchema,
  shipping: z
    .object({
      carrier: z.string().trim().min(1).max(60),
    })
    .passthrough(),
  // Total que a tela mostrou: se o do servidor for maior, pergunta antes.
  expectedTotalCents: z.number().int().positive().optional(),
});
