import { formatCurrency } from '@/lib/utils/format';

import type { CheckoutModel } from './checkoutModel';

// Linhas de valores do resumo: subtotal, descontos, taxas e frete.
export function TotalRows({ f }: { f: CheckoutModel }) {
  const {
    couponApplied,
    couponDropped,
    cartCoupon,
    payMethod,
    installments,
    selectedShipping,
    shippingLoading,
    pixDiscountPct,
    subtotal,
    couponDiscount,
    pixDiscount,
    creditFees,
    cardFeeCents,
  } = f;
  return (
    <>
      <div className="flex justify-between text-sm text-mid">
        <span>Subtotal</span>
        <span>{formatCurrency(subtotal)}</span>
      </div>
      {pixDiscount > 0 && payMethod === 'pix' && (
        <div className="flex justify-between text-sm font-medium text-emerald-700">
          <span>Desconto PIX ({pixDiscountPct}%)</span>
          <span>-{formatCurrency(pixDiscount)}</span>
        </div>
      )}
      {couponDiscount > 0 && (
        <div className="flex justify-between text-sm font-medium text-emerald-700">
          <span>Cupom {couponApplied?.code}</span>
          <span>-{formatCurrency(couponDiscount)}</span>
        </div>
      )}
      {cartCoupon && couponDropped?.code === cartCoupon && couponDiscount === 0 && (
        <p className="text-sm text-amber-700">
          {couponDropped.reason} ({couponDropped.code}).
        </p>
      )}
      {payMethod === 'credit' && creditFees > 0 && (
        <div className="flex justify-between text-sm text-mid">
          <span>Juros ({installments}x)</span>
          <span>+{formatCurrency(creditFees)}</span>
        </div>
      )}
      {payMethod === 'credit' && cardFeeCents > 0 && (
        <div className="flex justify-between text-sm text-mid">
          <span>Taxa do cartão</span>
          <span>+{formatCurrency(cardFeeCents)}</span>
        </div>
      )}
      <div className="flex justify-between text-sm">
        <span className="text-faint">Frete</span>
        {shippingLoading ? (
          <span className="animate-pulse text-xs text-faint">calculando…</span>
        ) : selectedShipping ? (
          <span className={selectedShipping.priceCents === 0 ? 'text-xs font-semibold text-emerald-700' : 'text-ink'}>
            {selectedShipping.priceCents === 0 ? 'Grátis' : formatCurrency(selectedShipping.priceCents)}
          </span>
        ) : (
          <span className="text-xs text-faint">a calcular</span>
        )}
      </div>
      {selectedShipping && (
        <div className="flex justify-between text-xs text-faint">
          <span>{selectedShipping.label}</span>
          <span>
            {selectedShipping.whenLabel ??
              (selectedShipping.estimatedDays === 0
                ? 'hoje'
                : `${selectedShipping.estimatedDays} ${selectedShipping.estimatedDays === 1 ? 'dia útil' : 'dias úteis'}`)}
          </span>
        </div>
      )}
    </>
  );
}
