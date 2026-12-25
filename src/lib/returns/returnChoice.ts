// Troca: qual peça nova vai no lugar de cada uma devolvida. Começa sem
// tamanho e cor escolhidos: antes vinha a mesma peça (mesma cor e tamanho)
// e quem queria outra cor ou tamanho podia mandar o pedido sem mexer.

export interface Choice {
  productId: string;
  variantId: string;
}

/** O mesmo produto, ainda sem variação escolhida. */
export function initialChoice(items: Array<{ sku: string; productId: string }>): Record<string, Choice> {
  return Object.fromEntries(items.map(i => [i.sku, { productId: i.productId, variantId: '' }]));
}

/** Variação ao trocar de produto: com uma só, já vem nela. */
export function variantOnProductChange(variants: Array<{ id: string }> | undefined): string {
  return variants?.length === 1 ? variants[0].id : '';
}

/** A variação que vale: a escolhida, ou a única que o produto tem. */
export function effectiveVariant(choice: Choice, variants: Array<{ id: string }> | undefined): string {
  if (choice.variantId && variants?.some(v => v.id === choice.variantId)) return choice.variantId;
  return variantOnProductChange(variants);
}
