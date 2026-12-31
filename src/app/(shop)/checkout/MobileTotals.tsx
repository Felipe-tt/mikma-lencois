import { Rolling } from '@/components/ui/Rolling';
import { SIZE_LABEL } from '@/lib/catalog/productOptions';
import { formatCurrency } from '@/lib/utils/format';

import type { CheckoutModel } from './checkoutModel';

// Resumo de valores repetido no celular.
export function MobileTotals({ f }: { f: CheckoutModel }) {
  const {
    couponApplied,
    couponDropped,
    cartCoupon,
    payMethod,
    installments,
    selectedShipping,
    pixDiscountPct,
    items,
    subtotal,
    couponDiscount,
    pixDiscount,
    total,
    installVal,
    creditFees,
    cardFeeCents,
  } = f;
  return (
    <>
      {/* Resumo de valores (mobile repetition) */}
      <div className="border border-mist bg-white rounded-2xl p-4 lg:hidden dark:bg-warm">
        <div className="tabular-nums flex flex-col gap-2 text-sm">
          {/* O que está sendo pago, logo acima do botão: antes só havia os valores. */}
          <ul className="border-mist mb-1 flex flex-col gap-1.5 border-b pb-3" aria-label="Itens do pedido">
            {items.map(item => (
              <li
                key={item.note ? `${item.sku}::${item.note}` : item.sku}
                className="flex justify-between gap-3 text-[13px]"
              >
                <span className="min-w-0 text-ink">
                  <span className="block truncate">
                    <span className="tabular-nums text-faint">{item.quantity}×</span> {item.productName}
                  </span>
                  {item.variant?.size && (
                    <span className="block text-[12px] text-faint">
                      {SIZE_LABEL[item.variant.size] ?? item.variant.size}
                    </span>
                  )}
                </span>
                <span className="tabular-nums shrink-0 text-mid">{formatCurrency(item.unitPrice * item.quantity)}</span>
              </li>
            ))}
          </ul>
          <div className="flex justify-between text-mid">
            <span>Subtotal</span>
            <span>{formatCurrency(subtotal)}</span>
          </div>
          {pixDiscount > 0 && payMethod === 'pix' && (
            <div className="flex justify-between font-medium text-emerald-700">
              <span>Desconto PIX ({pixDiscountPct}%)</span>
              <span>-{formatCurrency(pixDiscount)}</span>
            </div>
          )}
          {couponDiscount > 0 && (
            <div className="flex justify-between font-medium text-emerald-700">
              <span>Cupom {couponApplied?.code}</span>
              <span>-{formatCurrency(couponDiscount)}</span>
            </div>
          )}
          {cartCoupon && couponDropped?.code === cartCoupon && couponDiscount === 0 && (
            <p className="text-amber-700">
              {couponDropped.reason} ({couponDropped.code}).
            </p>
          )}
          {payMethod === 'credit' && creditFees > 0 && (
            <div className="flex justify-between text-mid">
              <span>Juros ({installments}x)</span>
              <span>+{formatCurrency(creditFees)}</span>
            </div>
          )}
          {payMethod === 'credit' && cardFeeCents > 0 && (
            <div className="flex justify-between text-mid">
              <span>Taxa do cartão</span>
              <span>+{formatCurrency(cardFeeCents)}</span>
            </div>
          )}
          <div className="flex justify-between text-mid">
            <span>Frete</span>
            <span className={selectedShipping?.priceCents === 0 ? 'font-semibold text-emerald-700' : ''}>
              {selectedShipping
                ? selectedShipping.priceCents === 0
                  ? 'Grátis'
                  : formatCurrency(selectedShipping.priceCents)
                : '-'}
            </span>
          </div>
          <div className="border-mist mt-1 flex justify-between border-t pt-2 font-bold text-ink">
            <span>Total</span>
            <span>
              <Rolling value={total}>{formatCurrency(total)}</Rolling>
            </span>
          </div>
          {payMethod === 'credit' && installments > 1 && (
            <p className="text-right text-[11px] text-faint">
              {installments}x de {formatCurrency(installVal)}
            </p>
          )}
        </div>
      </div>
    </>
  );
}
