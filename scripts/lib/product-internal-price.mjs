/**
 * Migração única dos produtos antigos: leva o preço da loja física
 * (storePrice) do produto, que é público, para products/{id}/interno/loja,
 * que só a equipe lê. Puro, sem banco: usado por
 * scripts/produtos-preco-interno.mjs e testado em
 * scripts/lib/product-internal-price.test.ts.
 *
 * Mesma precedência de savedStorePrice (src/lib/catalog/productInternal.ts): preço
 * que já está no interno vale mais que o do produto.
 */

const isValid = v => typeof v === 'number' && Number.isFinite(v) && v > 0;

/**
 * O que mudar num produto.
 * @param {Record<string, any>} product dados de products/{id}
 * @param {Record<string, any> | null | undefined} internal dados de products/{id}/interno/loja
 * @returns {{ interno: { storePrice?: number }, apagar: boolean, aviso: string | null }}
 */
export function migrateProduct(product, internal) {
  if (!product || !Object.hasOwn(product, 'storePrice')) return { interno: {}, apagar: false, aviso: null };
  const storePrice = product.storePrice;
  if (isValid(internal?.storePrice)) return { interno: {}, apagar: true, aviso: null };
  if (isValid(storePrice)) return { interno: { storePrice: Math.round(storePrice) }, apagar: true, aviso: null };
  // Valor que não é preço (zero, texto): o site já usava o price no lugar.
  return { interno: {}, apagar: true, aviso: 'storePrice inválido apagado (o site já usava o price)' };
}

/** true quando não há nada a mudar. */
export const isUnchanged = m => !m.apagar && !Object.keys(m.interno).length;
