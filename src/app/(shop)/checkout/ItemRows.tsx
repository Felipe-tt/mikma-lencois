import Image from 'next/image';

import { SwapNote } from '@/components/cart/SwapNote';
import { SIZE_LABEL } from '@/lib/catalog/productOptions';
import { formatCurrency } from '@/lib/utils/format';

import type { CheckoutModel } from './checkoutModel';

// Itens do carrinho no resumo.
export function ItemRows({ f }: { f: CheckoutModel }) {
  const { items } = f;
  return (
    <>
      {items.map(item => (
        <div key={item.note ? `${item.sku}::${item.note}` : item.sku} className="flex items-start gap-4">
          {/* Badge de quantidade fora do overflow-hidden da foto: dentro dele
          o canto era cortado e o número sumia. */}
          <div className="relative h-[68px] w-14 shrink-0">
            <div className="bg-paper border border-mist absolute inset-0 overflow-hidden rounded-xl">
              {item.image ? (
                <Image src={item.image} alt={item.productName} fill sizes="56px" className="object-cover" />
              ) : (
                <div className="font-display flex h-full items-center justify-center text-xs text-faint">M</div>
              )}
            </div>
            <span className="tabular-nums absolute -top-2 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1 text-[10px] font-bold text-paper ring-2 ring-paper">
              {item.quantity}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 pr-2 text-[13px] leading-snug font-medium text-ink">{item.productName}</p>
            {item.variant?.size && (
              <p className="mt-0.5 text-[11.5px] text-faint">
                {[SIZE_LABEL[item.variant.size] ?? item.variant.size, item.variant.colorName]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            <SwapNote note={item.note} image={item.swapImage} small />
          </div>
          <span className="font-display tabular-nums shrink-0 pt-0.5 text-[0.98rem] text-ink">
            {formatCurrency(item.unitPrice * item.quantity)}
          </span>
        </div>
      ))}
    </>
  );
}
