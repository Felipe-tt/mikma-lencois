import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/admin', () => ({ adminAuth: {}, adminDb: {} }));

const { productImagePath, productImageUrlSchema } = await import('./security');
const { CatalogDraftSchema } = await import('@/lib/catalog/catalogDraft');

const BUCKET = 'loja-teste.appspot.com';
const url = (path: string, bucket = BUCKET) =>
  `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=abc`;

const before = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
beforeAll(() => {
  process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = BUCKET;
});
afterAll(() => {
  process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = before;
});

describe('productImagePath (o que a exclusão do produto pode apagar)', () => {
  it('devolve o caminho de uma foto da pasta products/ do bucket da loja', () => {
    expect(productImagePath(url('products/2026/07/foto.webp'))).toBe('products/2026/07/foto.webp');
  });

  it('recusa arquivo fora de products/, outro bucket, outro host ou valor que não é texto', () => {
    expect(productImagePath(url('nfe/2026/nota.xml'))).toBeNull();
    expect(productImagePath(url('products/../nfe/nota.xml'))).toBeNull();
    expect(productImagePath(url('products/a.webp', 'outro-bucket'))).toBeNull();
    expect(productImagePath('https://exemplo.com/v0/b/loja-teste.appspot.com/o/products%2Fa.webp?x')).toBeNull();
    // Formato que a regex antiga da exclusão aceitava: qualquer host com /o/...?
    expect(productImagePath('https://exemplo.com/o/emails%2Fanexo.pdf?')).toBeNull();
    expect(productImagePath(42)).toBeNull();
    expect(productImagePath('nada')).toBeNull();
  });

  it('o schema das fotos do produto segue a mesma regra', () => {
    expect(productImageUrlSchema.safeParse(url('products/a.webp')).success).toBe(true);
    expect(productImageUrlSchema.safeParse(url('uber-proof/a.jpg')).success).toBe(false);
  });
});

describe('foto do rascunho do catálogo', () => {
  const path = 'products/2026/07/draft_1720000000000_ab12cd.webp';

  it('aceita a URL do próprio arquivo enviado', () => {
    expect(CatalogDraftSchema.partial().safeParse({ images: [{ url: url(path), path }] }).success).toBe(true);
  });

  it('recusa URL de outro arquivo, de outro bucket ou de outro site (ela vira a foto do produto)', () => {
    const other = url('nfe/2026/nota.xml');
    expect(CatalogDraftSchema.partial().safeParse({ images: [{ url: other, path }] }).success).toBe(false);
    expect(CatalogDraftSchema.partial().safeParse({ images: [{ url: url(path, 'outro'), path }] }).success).toBe(false);
    expect(
      CatalogDraftSchema.partial().safeParse({ images: [{ url: 'https://exemplo.com/a.webp', path }] }).success,
    ).toBe(false);
  });
});

describe('PATCH parcial do rascunho do catálogo', () => {
  it('não preenche com o padrão os campos que não vieram', async () => {
    const { CatalogDraftPatchSchema } = await import('@/lib/catalog/catalogDraft');
    const path = 'products/2026/07/draft_1720000000000_ab12cd.webp';
    const onlyImages = CatalogDraftPatchSchema.safeParse({ images: [{ url: url(path), path }] });
    expect(onlyImages.success && onlyImages.data).toEqual({ images: [{ url: url(path), path }] });
    const onlyName = CatalogDraftPatchSchema.safeParse({ name: 'Jogo', priceBRL: 10 });
    expect(onlyName.success && onlyName.data).toEqual({ name: 'Jogo', priceBRL: 10 });
  });
});
