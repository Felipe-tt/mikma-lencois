import { Card } from '@/components/ui/Card';
import { IconCard } from '@/components/ui/Icon';
import { InfoRow } from '@/components/ui/InfoRow';
import { paidOutside } from '@/lib/orders/internalCosts';
import { formatCurrency, formatWhen as quando } from '@/lib/utils/format';

import type { OrderPageModel } from './orderModel';

/** Pedido pago e depois cancelado: "Pago" sozinho escondia que falta devolver (ou que já foi). */
function paidLabel(refund: 'pending' | 'processing' | 'done' | undefined) {
  if (refund === 'done') return 'Devolvido ao cliente';
  if (refund === 'processing') return 'Devolução em andamento';
  if (refund === 'pending') return 'Pago, falta devolver';
  return 'Pago';
}

// Pagamento: situação, forma, valores e cobrança.
export function PaymentCard({ f }: { f: OrderPageModel }) {
  const {
    order,
    copied,
    simulatingPayment,
    simulatePaymentError,
    markingPaid,
    markPaidError,
    copy,
    simulatePayment,
    markPaidManually,
    subtotal,
  } = f;
  return (
    <Card variant="ficha" title="Pagamento" icon={IconCard}>
      {order.payment.abacateSandbox && (
        <div className="border -mt-1 mb-2.5 flex items-center gap-1.5 rounded-md border-amber-200 bg-amber-50 px-2.5 py-1.5">
          <span className="text-[15px] font-bold text-amber-700 sm:text-[13px]">Pagamento de teste</span>
          <span className="text-sm text-amber-600 sm:text-[12px]">· AbacatePay Dev Mode, nenhum valor real</span>
        </div>
      )}
      {/* Status do PAGAMENTO, não do pedido: "A caminho" aqui confundia. */}
      <InfoRow
        label="Situação"
        value={
          order.payment.paidAt
            ? paidLabel(order.payment.refundStatus)
            : order.payment.lateCaptureTxId
              ? 'Recebido depois do cancelamento'
              : order.status === 'payment_expired'
                ? 'PIX expirado'
                : order.status === 'cancelled'
                  ? 'Não pago'
                  : 'Aguardando pagamento'
        }
      />
      <InfoRow
        label={order.payment.paidAt ? 'Como pagou' : 'Forma escolhida'}
        value={
          order.payment.method === 'card'
            ? (order.payment.installments ?? 1) > 1
              ? `Cartão em ${order.payment.installments}x`
              : 'Cartão à vista'
            : 'PIX'
        }
      />
      <InfoRow label="Quando" value={order.payment.paidAt ? quando(order.payment.paidAt) : null} />
      {/* Mesma conta da página do pedido do cliente: produtos + frete - descontos = total. */}
      <div className="border-b border-warm py-2.5">
        {(() => {
          const o = order as typeof order & {
            productsCents?: number;
            shippingCents?: number;
            pixDiscountCents?: number;
            couponDiscountCents?: number;
          };
          const products = o.productsCents ?? subtotal;
          const discount = order.discountCents ?? 0;
          const shipping = o.shippingCents ?? Math.max(0, order.totalCents - products + discount);
          const pix = o.pixDiscountCents ?? 0;
          const coupon = o.couponDiscountCents ?? discount - pix;
          return (
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[15px] text-mid sm:text-[13px]">
                <span>Peças</span>
                <span className="tabular-nums">{formatCurrency(products)}</span>
              </div>
              <div className="flex justify-between text-[15px] text-mid sm:text-[13px]">
                <span>Frete</span>
                <span className="tabular-nums">{shipping === 0 ? 'Grátis' : formatCurrency(shipping)}</span>
              </div>
              {pix > 0 && (
                <div className="flex justify-between text-[15px] text-emerald-700 sm:text-[13px]">
                  <span>Desconto no PIX</span>
                  <span className="tabular-nums">- {formatCurrency(pix)}</span>
                </div>
              )}
              {coupon > 0 && (
                <div className="flex justify-between text-[15px] text-emerald-700 sm:text-[13px]">
                  <span>Cupom{order.couponCode ? ` ${order.couponCode}` : ''}</span>
                  <span className="tabular-nums">- {formatCurrency(coupon)}</span>
                </div>
              )}
              <div className="mt-1 flex justify-between">
                <span className="text-[15px] font-bold text-ink sm:text-[14px]">
                  {order.payment.paidAt ? 'Total pago' : 'Total'}
                </span>
                <span className="tabular-nums text-[16px] font-bold text-ink">{formatCurrency(order.totalCents)}</span>
              </div>
            </div>
          );
        })()}
      </div>
      {order.payment.method === 'pix' && order.payment.pixCopyPaste && order.status === 'pending_payment' && (
        <div className="border-b border-warm py-2.5">
          <button
            onClick={() => copy(order.payment.method === 'pix' ? order.payment.pixCopyPaste! : '', 'pix')}
            className="border border-mist min-h-12 w-full rounded-xl text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[13px]"
          >
            {copied === 'pix' ? 'Código PIX copiado!' : 'Copiar código PIX para mandar ao cliente'}
          </button>
        </div>
      )}
      {order.payment.method === 'pix' && order.payment.abacateSandbox && order.status === 'pending_payment' && (
        <div className="pt-3">
          <button
            onClick={simulatePayment}
            disabled={simulatingPayment}
            className="w-full rounded-xl bg-amber-600 py-2.5 text-[15px] font-bold text-white transition-colors hover:bg-amber-700 disabled:opacity-50 sm:text-[13px]"
          >
            {simulatingPayment ? 'Simulando…' : 'Simular pagamento (teste)'}
          </button>
          {simulatePaymentError && (
            <p role="alert" className="mt-2 text-[15px] text-red-600 sm:text-[12px]">
              {simulatePaymentError}
            </p>
          )}
        </div>
      )}

      {(order.status === 'pending_payment' || order.status === 'payment_expired') && !order.payment.abacateSandbox && (
        <div className="mt-1 border-t border-warm pt-3">
          <p className="mb-2 text-[15px] leading-relaxed text-faint sm:text-[13px]">
            Cliente pagou por fora (dinheiro, transferência, outra plataforma)? Confirme manualmente, sem esperar o
            PIX/cartão.
          </p>
          <button
            onClick={markPaidManually}
            disabled={markingPaid}
            className="w-full rounded-xl bg-ink py-2.5 text-[15px] font-bold text-paper transition-colors hover:bg-ink/80 disabled:opacity-50 sm:text-[13px]"
          >
            {markingPaid ? 'Confirmando…' : 'Marcar como pago manualmente'}
          </button>
          {markPaidError && (
            <p role="alert" className="mt-2 text-[15px] text-red-600 sm:text-[12px]">
              {markPaidError}
            </p>
          )}
        </div>
      )}

      {paidOutside(order.payment) && (
        <div className="border border-mist mt-2.5 rounded-md bg-warm px-2.5 py-1.5">
          <p className="text-[15px] text-mid sm:text-[12px]">
            <span className="font-semibold">Confirmado manualmente</span>
            {order.payment.confirmedManuallyNote ? ` · ${order.payment.confirmedManuallyNote}` : ''}
          </p>
        </div>
      )}
    </Card>
  );
}
