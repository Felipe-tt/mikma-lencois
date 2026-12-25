import { z } from 'zod';

/** POST /api/checkout/validate-coupon */
export const validateCouponSchema = z.object({
  code: z
    .string()
    .min(1)
    .max(32)
    .regex(/^[A-Z0-9_-]+$/i),
  orderCents: z.number().int().positive().max(10_000_000), // max R$ 100.000
});
