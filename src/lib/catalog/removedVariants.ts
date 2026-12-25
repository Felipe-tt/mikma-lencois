export interface VariantStock {
  quantity: number;
  reserved: number;
}

/**
 * Variações que saem do produto ao salvar a edição, a partir do estoque
 * lido na hora do salvamento. `reservadas` têm pedido aguardando pagamento:
 * não dá para apagar o SKU (a regra recusa) e tirar a variação do produto
 * deixava o estoque invisível quando o pedido fosse cancelado.
 */
export function removedVariants(
  productId: string,
  stock: Record<string, VariantStock>,
  currentVariantIds: Iterable<string>,
): { removidas: string[]; comEstoque: string[]; reservadas: string[] } {
  const current = new Set([...currentVariantIds].map(v => `${productId}_${v}`));
  const removed = Object.keys(stock).filter(sku => !current.has(sku));
  return {
    removidas: removed,
    comEstoque: removed.filter(sku => (stock[sku].quantity ?? 0) > 0 || (stock[sku].reserved ?? 0) > 0),
    reservadas: removed.filter(sku => (stock[sku].reserved ?? 0) > 0),
  };
}
