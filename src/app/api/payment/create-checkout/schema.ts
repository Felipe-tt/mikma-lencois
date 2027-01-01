import { z } from 'zod';

import { addressSchema } from '@/lib/platform/security';

export const createCheckoutSchema = z
  .object({
    address: addressSchema,
    installments: z.coerce.number().int().min(1).max(12).default(1),
    shipping: z
      .object({
        carrier: z.string().trim().min(1).max(60),
      })
      .passthrough(),
    // Cartão no próprio site: token de uso único gerado pelo abacatepay.js.
    // Sem ele, segue o fluxo antigo (página de pagamento da AbacatePay).
    cardToken: z
      .string()
      .regex(/^ctok_[A-Za-z0-9_-]{4,200}$/)
      .optional(),
    // Ou um cartão salvo na conta (id nosso; o cardToken fica no servidor).
    savedCardId: z
      .string()
      .regex(/^sc_[A-Za-z0-9_-]{16,40}$/)
      .optional(),
    // Cartão digitado agora: o cliente marcou "Salvar este cartão".
    saveCard: z.boolean().optional(),
    // Valor que a página usou no AbacatePay.create: a cobrança precisa ser igual.
    expectedTotalCents: z.number().int().min(100).optional(),
    // Id do toque em Pagar: se a resposta se perder, a tela acha o pedido por ele.
    attemptId: z.uuid().optional(),
    customer: z
      .object({
        name: z.string().trim().min(2).max(150),
        taxId: z.string().trim().min(11).max(18),
        cellphone: z.string().trim().min(8).max(20),
      })
      .optional(),
  })
  .refine(v => !(v.cardToken && v.savedCardId), {
    message: 'cardToken ou savedCardId, nunca os dois',
  })
  .refine(v => !(v.cardToken || v.savedCardId) || (v.expectedTotalCents !== undefined && v.customer !== undefined), {
    message: 'cartão no site exige expectedTotalCents e customer',
  })
  .refine(v => !v.saveCard || !!v.cardToken, {
    message: 'saveCard só com cartão digitado agora',
  });
