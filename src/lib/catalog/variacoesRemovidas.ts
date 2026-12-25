export interface EstoqueVariacao {
  quantity: number;
  reserved: number;
}

/**
 * Variações que saem do produto ao salvar a edição, a partir do estoque
 * lido na hora do salvamento. `reservadas` têm pedido aguardando pagamento:
 * não dá para apagar o SKU (a regra recusa) e tirar a variação do produto
 * deixava o estoque invisível quando o pedido fosse cancelado.
 */
export function variacoesRemovidas(
  productId: string,
  estoque: Record<string, EstoqueVariacao>,
  variantIdsAtuais: Iterable<string>,
): { removidas: string[]; comEstoque: string[]; reservadas: string[] } {
  const atuais = new Set([...variantIdsAtuais].map(v => `${productId}_${v}`));
  const removidas = Object.keys(estoque).filter(sku => !atuais.has(sku));
  return {
    removidas,
    comEstoque: removidas.filter(sku => (estoque[sku].quantity ?? 0) > 0 || (estoque[sku].reserved ?? 0) > 0),
    reservadas: removidas.filter(sku => (estoque[sku].reserved ?? 0) > 0),
  };
}
