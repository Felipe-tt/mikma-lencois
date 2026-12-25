/**
 * Migração única dos produtos antigos: leva o preço da loja física
 * (storePrice) do produto, que é público, para products/{id}/interno/loja,
 * que só a equipe lê. Puro, sem banco: usado por
 * scripts/produtos-preco-interno.mjs e testado em
 * scripts/lib/produtos-preco-interno.test.ts.
 *
 * Mesma precedência de savedStorePrice (src/lib/catalog/productInternal.ts): preço
 * que já está no interno vale mais que o do produto.
 */

const valido = v => typeof v === 'number' && Number.isFinite(v) && v > 0;

/**
 * O que mudar num produto.
 * @param {Record<string, any>} produto dados de products/{id}
 * @param {Record<string, any> | null | undefined} interno dados de products/{id}/interno/loja
 * @returns {{ interno: { storePrice?: number }, apagar: boolean, aviso: string | null }}
 */
export function migrarProduto(produto, interno) {
  if (!produto || !Object.hasOwn(produto, 'storePrice')) return { interno: {}, apagar: false, aviso: null };
  const daqui = produto.storePrice;
  if (valido(interno?.storePrice)) return { interno: {}, apagar: true, aviso: null };
  if (valido(daqui)) return { interno: { storePrice: Math.round(daqui) }, apagar: true, aviso: null };
  // Valor que não é preço (zero, texto): o site já usava o price no lugar.
  return { interno: {}, apagar: true, aviso: 'storePrice inválido apagado (o site já usava o price)' };
}

/** true quando não há nada a mudar. */
export const semMudanca = m => !m.apagar && !Object.keys(m.interno).length;
