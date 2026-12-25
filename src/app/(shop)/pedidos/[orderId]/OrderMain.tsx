import { SwapNote } from '@/components/cart/SwapNote';
import { Thumb } from '@/components/ui/Thumb';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { orderBreakdown, type OrderBreakdownInput } from '@/lib/orders/orderBreakdown';
import { formatCurrency, formatTsDateTime } from '@/lib/utils/format';

import { TimelineIcon } from './OrderIcons';
import type { CustomerOrderModel } from './orderModel';
import { TIMELINE_TONE, TIMELINE_TONE_MUTED } from './orderSteps';

// Coluna principal: itens e histórico do pedido.
export function OrderMain({ f }: { f: CustomerOrderModel }) {
  const { order, timeline } = f;
  return (
    <>
      {/* Itens */}
      <section>
        <h2 className="mb-3 font-sans text-xs font-bold tracking-[0.15em] text-faint uppercase">Itens</h2>
        <div className="border border-mist flex flex-col divide-y divide-mist overflow-hidden rounded-2xl">
          {order.items.map(item => (
            <div key={item.note ? `${item.sku}::${item.note}` : item.sku} className="flex items-center gap-4 px-5 py-4">
              <span className="relative h-[60px] w-12 shrink-0 overflow-hidden rounded-lg bg-warm">
                {item.image && <Thumb src={item.image} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">{item.productName}</p>
                <p className="mt-0.5 text-xs text-faint">
                  {[
                    variantLabel({
                      size: item.variant.size,
                      color: item.variant.color,
                      colorName: item.variant.colorName,
                    }),
                    `${item.quantity}x`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <SwapNote note={item.note} image={(item as { swapImage?: string }).swapImage} />
              </div>
              <span className="shrink-0 text-sm font-semibold text-ink">
                {formatCurrency(item.unitPrice * item.quantity)}
              </span>
            </div>
          ))}
          {/* Conta fechada como no checkout: antes os itens somavam
                    R$ 379,80 e o total dizia R$ 404,80, sem o frete. */}
          {(() => {
            const { products, shipping, pix, coupon, cardFee } = orderBreakdown(order as OrderBreakdownInput);
            return (
              <div className="flex flex-col gap-2 px-5 py-3.5 text-sm">
                <div className="flex justify-between text-mid">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{formatCurrency(products)}</span>
                </div>
                <div className="flex justify-between text-mid">
                  <span>Frete</span>
                  <span className={`tabular-nums ${shipping === 0 ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>
                    {shipping === 0 ? 'Grátis' : formatCurrency(shipping)}
                  </span>
                </div>
                {pix > 0 && (
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                    <span>Desconto no PIX</span>
                    <span className="tabular-nums">− {formatCurrency(pix)}</span>
                  </div>
                )}
                {coupon > 0 && (
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                    <span>Cupom{order.couponCode ? ` ${order.couponCode}` : ''}</span>
                    <span className="tabular-nums">− {formatCurrency(coupon)}</span>
                  </div>
                )}
                {cardFee > 0 && (
                  <div className="flex justify-between text-mid">
                    <span>Taxa do cartão</span>
                    <span className="tabular-nums">+ {formatCurrency(cardFee)}</span>
                  </div>
                )}
              </div>
            );
          })()}
          <div className="flex justify-between px-5 py-4 font-semibold text-ink">
            <span>Total</span>
            <span className="font-display text-xl">{formatCurrency(order.totalCents)}</span>
          </div>
        </div>
      </section>

      {/* Timeline interna do pedido */}
      {timeline.length > 0 && (
        <section>
          <h2 className="mb-3 font-sans text-xs font-bold tracking-[0.15em] text-faint uppercase">Histórico</h2>
          <div className="border border-mist rounded-2xl p-5">
            <div className="relative">
              {timeline.length > 1 && <div className="absolute top-4 bottom-4 left-[15px] w-px bg-mist" />}
              <div className="flex flex-col gap-4">
                {timeline.map((ev, i) => {
                  const isLatest = i === 0;
                  const tone = isLatest ? (TIMELINE_TONE[ev.status] ?? TIMELINE_TONE_MUTED) : TIMELINE_TONE_MUTED;
                  return (
                    <div key={i} className="flex items-start gap-3.5">
                      <div
                        className={`relative z-10 flex shrink-0 items-center justify-center rounded-full ${tone} h-8 w-8 ${isLatest ? 'ring-4 ring-paper' : ''}`}
                      >
                        <TimelineIcon status={ev.status} />
                      </div>
                      <div className="pt-1">
                        <p className={isLatest ? 'text-sm font-semibold text-ink' : 'text-sm font-medium text-mid'}>
                          {ev.title}
                        </p>
                        {ev.detail && <p className="mt-0.5 text-xs text-faint">{ev.detail}</p>}
                        <p className="tabular-nums mt-1 text-xs text-faint">{formatTsDateTime(ev.at)}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      )}
    </>
  );
}
