// Troca: qual peça nova vai no lugar de cada uma devolvida. Começa sem
// tamanho e cor escolhidos: antes vinha a mesma peça (mesma cor e tamanho)
// e quem queria outra cor ou tamanho podia mandar o pedido sem mexer.

export interface Escolha {
  productId: string;
  variantId: string;
}

/** O mesmo produto, ainda sem variação escolhida. */
export function escolhaInicial(items: Array<{ sku: string; productId: string }>): Record<string, Escolha> {
  return Object.fromEntries(items.map(i => [i.sku, { productId: i.productId, variantId: '' }]));
}

/** Variação ao trocar de produto: com uma só, já vem nela. */
export function variacaoAoTrocarProduto(variants: Array<{ id: string }> | undefined): string {
  return variants?.length === 1 ? variants[0].id : '';
}

/** A variação que vale: a escolhida, ou a única que o produto tem. */
export function variacaoEfetiva(escolha: Escolha, variants: Array<{ id: string }> | undefined): string {
  if (escolha.variantId && variants?.some(v => v.id === escolha.variantId)) return escolha.variantId;
  return variacaoAoTrocarProduto(variants);
}
