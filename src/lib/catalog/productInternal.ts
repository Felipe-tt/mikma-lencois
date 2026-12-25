/**
 * Dados do produto que só a equipe vê: o preço da loja física. Ficam em
 * products/{id}/interno/loja, que as regras só abrem para a equipe; o
 * próprio produto é público (o que está à venda). Produto de antes da
 * mudança ainda tem storePrice no documento: vale até a migração
 * (scripts/produtos-preco-interno.mjs) levar para o interno.
 */

const PRODUCT_INTERNAL_DOC = 'loja';

/** Caminho do documento interno de um produto. */
export function productInternalPath(productId: string): string {
  return `products/${productId}/interno/${PRODUCT_INTERNAL_DOC}`;
}

const validCents = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/**
 * Preço da loja física gravado (interno primeiro, depois o campo antigo do
 * produto), ou undefined quando nenhum dos dois tem. Quem precisa de um
 * número sempre usa currentStorePrice (lib/catalog/bulkProducts), que cai no price.
 */
export function savedStorePrice(
  product: { storePrice?: unknown } | null | undefined,
  internal: { storePrice?: unknown } | null | undefined,
): number | undefined {
  if (validCents(internal?.storePrice)) return internal.storePrice;
  if (validCents(product?.storePrice)) return product.storePrice;
  return undefined;
}

/** O produto com o storePrice do interno (ou o antigo, se ainda não migrou). */
export function withStorePrice<T extends { storePrice?: unknown }>(
  product: T,
  internal: { storePrice?: unknown } | null | undefined,
): T {
  const store = savedStorePrice(product, internal);
  const { storePrice: _old, ...rest } = product;
  void _old;
  return (store === undefined ? rest : { ...rest, storePrice: store }) as T;
}
