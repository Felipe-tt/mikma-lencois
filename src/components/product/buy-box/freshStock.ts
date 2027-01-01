import { lineAvailable } from '@/lib/cart/cartLine';
import type { CartItem } from '@/types';

/**
 * Quantas peças há agora: o número da página é o de quando ela abriu. Sem
 * resposta rápida, undefined: não prende quem quer comprar, e o servidor
 * confere de novo ao pagar.
 */
export async function freshStock(
  line: Pick<CartItem, 'sku' | 'swapSku' | 'swapQtyPerUnit'>,
): Promise<number | undefined> {
  const skus = [line.sku, line.swapSku].filter(Boolean).join(',');
  try {
    const res = await fetch(`/api/stock?skus=${encodeURIComponent(skus)}`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return undefined;
    return lineAvailable(line as CartItem, (await res.json()) as Record<string, number>);
  } catch {
    return undefined;
  }
}

/** O que dizer quando não há o bastante (null = há). */
export function shortStock(left: number | undefined, wanted: number): string | null {
  if (left === undefined || left >= wanted) return null;
  // A última peça pode estar guardada para o PIX que ela mesma gerou.
  if (left === 0) return 'Este item acabou de esgotar. Se você já fez o pedido, ele está em Meus pedidos.';
  return left === 1
    ? 'Agora só resta 1 peça. Diminua a quantidade.'
    : `Agora só restam ${left} peças. Diminua a quantidade.`;
}
