'use client';

import { ProductSheet } from '@/components/cart/ProductSheet';
import { linesForProduct, type PackageLine } from '@/lib/shipping/packageContents';
import type { Product } from '@/types';

// Folha de escolha do produto no "montar junto" (page.tsx).

/** Escolha da opção do produto (tamanho, cor, fronha) antes de pôr no carrinho. */
export function PickSheet({
  product,
  onClose,
  pillowcases,
  sizeTable,
  post,
}: {
  product: Product;
  onClose: () => void;
  pillowcases: Product[];
  sizeTable: { lines: PackageLine[]; note: string };
  post: (change: object) => Promise<true | string>;
}) {
  return (
    <ProductSheet
      product={product}
      onClose={onClose}
      fronhas={pillowcases}
      packageLines={linesForProduct(sizeTable.lines, {
        category: product.category,
        sizes: product.variants.map(v => v.size),
        fronhaCount: product.fronhaCount,
      })}
      packageNote={sizeTable.note}
      onAdd={(variantId, opts) =>
        post({
          op: 'add',
          productId: product.id,
          variantId,
          ...(opts.swapSku ? { swapSku: opts.swapSku } : {}),
          ...(opts.quantity > 1 ? { quantity: opts.quantity } : {}),
        })
      }
    />
  );
}
