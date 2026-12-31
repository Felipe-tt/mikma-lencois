import { z } from 'zod';

import { bulkChangesSchema, MAX_BULK_PRODUCTS } from '@/lib/catalog/bulkProducts';
import { CatalogDraftSchema } from '@/lib/catalog/catalogDraft';

import { REPLY_MAX } from './reviewSummary';

/** POST /api/painel/catalog-drafts: rascunhos de um CSV já lido no navegador. */
export const catalogDraftImportSchema = z.object({
  items: z.array(CatalogDraftSchema.partial()).min(1).max(500),
});

// Só webp, as imagens de rascunho já chegam convertidas pelo navegador
// (ver compressToWebp no client) antes de pedir a URL assinada.
const DRAFT_UPLOAD_TYPES = new Set(['image/webp']);
export const DRAFT_UPLOAD_MAX_BYTES = 5 * 1024 * 1024; // 5MB

/** POST /api/painel/catalog-drafts/sign-upload */
export const draftSignUploadSchema = z.object({
  files: z
    .array(
      z.object({
        contentType: z.string().refine(t => DRAFT_UPLOAD_TYPES.has(t), 'Só aceitamos webp aqui'),
        sizeBytes: z.number().int().positive().max(DRAFT_UPLOAD_MAX_BYTES, 'Arquivo muito grande (máx 5MB)'),
      }),
    )
    .min(1)
    .max(20),
});

const VALID_PRODUCT_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** POST /api/painel/produtos/massa */
export const bulkProductsSchema = z
  .object({
    ids: z
      .array(z.string().regex(VALID_PRODUCT_ID))
      .min(1)
      .max(MAX_BULK_PRODUCTS)
      .refine(ids => new Set(ids).size === ids.length, 'Produto repetido'),
    changes: bulkChangesSchema,
    /** Preço da loja que a prévia mostrou, na ordem de `ids`: repetir não aumenta duas vezes. */
    from: z.array(z.number().int().min(0)).optional(),
  })
  .strict();

/** POST /api/products/[id]/restock-request: "avise-me quando chegar". */
export const restockRequestBodySchema = z.object({ email: z.unknown(), variantId: z.unknown() });
export const restockEmailSchema = z.string().trim().toLowerCase().email().max(200);
// Letras com acento valem: os produtos antigos têm variação "casal_algodão",
// e a regra só com \w recusava todas, devolvendo "Confira o e-mail.".
export const restockVariantSchema = z.string().regex(/^[\p{L}\p{N}_-]{1,64}$/u);

/** PATCH /api/reviews: resposta da loja (vazia apaga). */
export const reviewReplySchema = z.object({ text: z.string().trim().max(REPLY_MAX) });

/** POST /api/reviews: avaliação de um produto de pedido entregue. */
export const reviewSchema = z.object({
  orderId: z.string().min(1).max(128),
  productId: z.string().min(1).max(128),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional().default(''),
});
