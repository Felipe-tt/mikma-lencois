import { z } from 'zod';

import { productImageUrlSchema } from '@/lib/platform/security';

// Fora de catalog/schema.ts: este puxa lib/platform/security (servidor).
const productVariantSchema = z.object({
  id: z.string().max(64),
  size: z.enum(['solteiro', 'casal', 'queen', 'king', 'berco', 'unico']),
  color: z.string().max(64).optional().default(''),
  fabric: z.string().max(64).optional().default(''),
});

/** POST /api/products: produto novo. */
export const productCreateSchema = z.object({
  name: z.string().min(2).max(200),
  description: z.string().min(10).max(5000),
  price: z.number().int().positive().max(100_000_00), // max R$100.000
  images: z.array(productImageUrlSchema).min(1).max(20),
  category: z.string().min(1).max(100),
  tags: z.array(z.string().max(50)).max(20).default([]),
  variants: z.array(productVariantSchema).min(1).max(50),
  active: z.boolean().default(true),
});

/** PATCH /api/products/[id]: campos que a equipe pode mudar. */
export const productUpdateSchema = z.object({
  name: z.string().min(2).max(200).optional(),
  description: z.string().min(10).max(5000).optional(),
  price: z.number().int().positive().max(100_000_00).optional(),
  images: z.array(productImageUrlSchema).max(20).optional(),
  category: z.string().max(100).optional(),
  tags: z.array(z.string().max(50)).max(20).optional(),
  active: z.boolean().optional(),
});
