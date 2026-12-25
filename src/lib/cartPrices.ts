import type { CartItem } from '@/types';

export interface PriceChange {
  productName: string;
  from: number;
  to: number;
}

/**
 * Itens do carrinho com o preço atual de cada produto. O carrinho guarda o
 * preço de quando o item entrou e o servidor cobra o preço atual: sem isso,
 * o resumo mostrava um valor e o pagamento era de outro (no cartão, o
 * "valor do pedido mudou" se repetia a cada tentativa). Devolve null quando
 * nada mudou.
 */
export function withCurrentPrices(
  items: CartItem[],
  prices: Map<string, number>,
): { items: CartItem[]; changes: PriceChange[] } | null {
  const changes: PriceChange[] = [];
  const next = items.map(item => {
    const price = prices.get(item.productId);
    if (price === undefined || !Number.isInteger(price) || price <= 0 || price === item.unitPrice) return item;
    if (!changes.some(c => c.productName === item.productName)) {
      changes.push({ productName: item.productName, from: item.unitPrice, to: price });
    }
    return { ...item, unitPrice: price };
  });
  return changes.length ? { items: next, changes } : null;
}

/**
 * Chave dos produtos do carrinho (ids sem repetição, em ordem). A leitura
 * do preço e do "ainda à venda" depende dela, não do carrinho inteiro: o
 * documento do carrinho muda a cada quantidade, recado ou presença do
 * "Montar junto" (a cada 45 s por pessoa no link), e cada mudança lia de
 * novo todos os produtos no Firestore.
 */
export function cartProductKey(items: Array<Pick<CartItem, 'productId'>>): string {
  return Array.from(new Set(items.map(i => i.productId)))
    .sort()
    .join(',');
}

/**
 * Recusa das regras ao ler um produto: fora do catálogo ou excluído (só o
 * que está à venda é público). A tela trata como "indisponível".
 */
export function isPermissionDenied(err: unknown): boolean {
  return !!err && typeof err === 'object' && (err as { code?: unknown }).code === 'permission-denied';
}
