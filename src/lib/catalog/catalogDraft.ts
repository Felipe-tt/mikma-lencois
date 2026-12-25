// Schema compartilhado dos rascunhos de catálogo, importados de um CSV
// qualquer, ficam salvos como rascunho (sem afetar a loja) até alguém
// terminar de revisar/completar os campos e publicar como produto de verdade.
import { z } from 'zod';

import { formatColorName } from '@/lib/catalog/colorNameMatch';
import { SIZES } from '@/lib/catalog/productOptions';

/** Caminho de imagem de rascunho, como a rota sign-upload gera. */
export const DRAFT_IMAGE_PATH_RE = /^products\/\d{4}\/\d{2}\/draft_\d+_[a-z0-9]+\.webp$/;

/**
 * Imagens que saíram da lista do rascunho num PATCH (ex.: "remover" no
 * painel): os arquivos delas ficariam órfãos no Storage. Só caminhos de
 * rascunho, nunca algo que ainda esteja na lista nova.
 */
export function removedDraftImagePaths(before: unknown, after: Array<{ path: string }>): string[] {
  const keep = new Set(after.map(i => i.path));
  const old = Array.isArray(before) ? before : [];
  return [
    ...new Set(
      old
        .map(i => (i && typeof i === 'object' ? (i as { path?: unknown }).path : undefined))
        .filter((p): p is string => typeof p === 'string' && DRAFT_IMAGE_PATH_RE.test(p) && !keep.has(p)),
    ),
  ];
}

const DraftImageSchema = z
  .object({
    url: z.string().url().max(500),
    // Caminho no Storage, pra permitir apagar depois. Restrito ao padrão
    // exato gerado pela rota sign-upload (products/AAAA/MM/draft_*.webp) -
    // sem essa validação, o campo aceitava qualquer string, e um seller/
    // admin mal-intencionado (ou com a conta comprometida) podia colocar
    // aqui o caminho de QUALQUER outro arquivo do bucket (ex: a imagem de
    // um produto publicado) e apagá-lo de verdade ao excluir o próprio
    // rascunho, o delete usa o Admin SDK, que ignora storage.rules.
    path: z.string().max(300).regex(DRAFT_IMAGE_PATH_RE, 'Caminho de imagem inválido'),
  })
  .refine(
    // A URL vira a foto do produto ao publicar: tem que ser a do próprio
    // arquivo enviado (bucket da loja, mesmo caminho). Antes valia qualquer
    // URL, e com ela a exclusão do produto apagava outro arquivo do bucket.
    img => draftImageUrlPath(img.url) === img.path,
    { message: 'URL de imagem inválida', path: ['url'] },
  );

/** Caminho no bucket da loja de uma URL do Firebase Storage, ou null. */
function draftImageUrlPath(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.hostname !== 'firebasestorage.googleapis.com') return null;
    const m = u.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
    const bucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '';
    if (!m || !bucket || m[1] !== bucket) return null;
    return decodeURIComponent(m[2]);
  } catch {
    return null;
  }
}

// Campos livres na importação (o CSV de origem raramente bate 100% com o
// enum de tamanho/categoria da loja), size/category ficam como string aberta
// no rascunho, e só são validados contra o enum na hora de publicar.
export const CatalogDraftSchema = z.object({
  name: z.string().max(200).default(''),
  description: z.string().max(2000).default(''),
  category: z.string().max(100).default(''),
  size: z.string().max(50).default(''),
  fabric: z.string().max(100).default(''),
  // Mesma escrita do cadastro: "azul marinho" e "Azul Marinho" são a mesma cor.
  colorName: z.string().max(64).default('').transform(formatColorName),
  colorHex: z.string().max(16).default(''),
  priceBRL: z.number().nonnegative().max(100_000).nullable().default(null),
  weightKg: z.number().nonnegative().max(200).nullable().default(null),
  pieceCount: z.number().int().positive().max(20).nullable().default(null),
  images: z.array(DraftImageSchema).max(20).default([]),
  sourceRaw: z.string().max(1000).default(''), // linha original do CSV, pra conferência
});

export type CatalogDraftInput = z.infer<typeof CatalogDraftSchema>;

// Mesmo schema mas todos os campos opcionais, usado no PATCH parcial.
// No zod 4 o .partial() ainda preenche o .default() de quem não veio: um
// PATCH só com as imagens zerava nome, preço e peso, e salvar os campos
// zerava as imagens. Por isso o parse tira o que não veio no corpo.
const DraftPatchFields = CatalogDraftSchema.partial();

export const CatalogDraftPatchSchema = {
  safeParse(body: unknown): ReturnType<typeof DraftPatchFields.safeParse> {
    const parsed = DraftPatchFields.safeParse(body);
    if (!parsed.success || !body || typeof body !== 'object') return parsed;
    const sent = new Set(Object.keys(body));
    const data = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => sent.has(k)));
    return { ...parsed, data: data as typeof parsed.data };
  },
};

// Fronha não tem "tamanho de cama", é peça única, então não exigimos
// (e o publish já força size = 'unico' nesse caso).
export function isSizeless(category: string): boolean {
  return category.trim().toLowerCase() === 'fronhas';
}

export function isDraftReadyToPublish(d: Partial<CatalogDraftInput>): string | null {
  if (!d.name || d.name.trim().length < 2) return 'Nome muito curto';
  if (!d.priceBRL || d.priceBRL <= 0) return 'Preço inválido';
  if (!d.weightKg || d.weightKg <= 0) return 'Peso obrigatório (usado no cálculo de frete)';
  if (!d.category || d.category.trim().length === 0) return 'Categoria obrigatória';
  if (!isSizeless(d.category) && (!d.size || !(SIZES as readonly string[]).includes(d.size))) return 'Tamanho inválido';
  if (!d.images || d.images.length === 0) return 'Adicione ao menos uma imagem';
  return null;
}
