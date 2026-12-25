import { z } from 'zod';

import { bulkChangesSchema, MAX_BULK_PRODUCTS } from '@/lib/catalog/bulkProducts';
import { CatalogDraftSchema } from '@/lib/catalog/catalogDraft';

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
  })
  .strict();
