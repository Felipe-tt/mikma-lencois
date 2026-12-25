import Link from 'next/link';

import { IconCheck } from '@/components/ui/Icon';
import { customerCancelReason } from '@/lib/orders/customerTimeline';
import { formatCurrency, formatTs } from '@/lib/utils/format';

import { StepIcon } from './OrderIcons';
import type { CustomerOrderModel } from './orderModel';
import { STATUS_STEPS } from './orderSteps';

// Cancelado (motivo e reembolso) ou a barra de progresso do pedido.
export function OrderProgress({ f }: { f: CustomerOrderModel }) {
  const { order, isCancelled, currentStep } = f;
  return (
    <>
      {/* ── Cancelado: motivo e reembolso (antes só um selo vermelho) ── */}
      {isCancelled &&
        (() => {
          const reason = customerCancelReason(order.timeline);
          const wasPaid = !!order.payment.paidAt;
          return (
            <div className="border mb-8 rounded-3xl border-red-200 bg-red-50/60 p-5 sm:p-6 dark:border-red-500/30 dark:bg-red-500/10">
              <p className="font-display text-[1.3rem] leading-tight text-ink">Este pedido foi cancelado</p>
              {reason && <p className="mt-1.5 text-[13.5px] leading-relaxed text-mid">{reason}</p>}
              <p className="mt-3 text-[13.5px] leading-relaxed text-ink">
                {!wasPaid
                  ? 'Nenhuma cobrança foi feita.'
                  : // Antes dizia "será feito" mesmo com o dinheiro já devolvido.
                    order.payment.refundStatus === 'done'
                    ? `Devolvemos ${formatCurrency(order.totalCents)}${order.payment.refundedAt ? ` em ${formatTs(order.payment.refundedAt)}` : ''}, pelo mesmo meio de pagamento.${order.payment.method === 'card' ? ' No cartão, o valor pode aparecer só na próxima fatura.' : ''}`
                    : order.payment.refundStatus === 'processing'
                      ? `Estamos devolvendo ${formatCurrency(order.totalCents)} pelo mesmo meio de pagamento.`
                      : `O reembolso de ${formatCurrency(order.totalCents)} será feito pelo mesmo meio de pagamento.`}
              </p>
              <Link href="/produtos" className="btn-primary mt-5">
                Ver produtos
              </Link>
            </div>
          );
        })()}

      {/* ── Progress bar ─────────────────────────────────────────── */}
      {!isCancelled && (
        <div className="mb-10">
          {/* Steps */}
          <ol className="flex items-start" aria-label="Andamento do pedido">
            {STATUS_STEPS.map((step, i) => (
              <li
                key={step.status}
                aria-current={i === currentStep ? 'step' : undefined}
                className="relative flex flex-1 flex-col items-center"
              >
                {/* linha conectora */}
                {i > 0 && (
                  <div
                    aria-hidden="true"
                    className={`absolute top-[18px] right-1/2 h-[2px] w-full transition-colors duration-300 ${
                      i <= currentStep ? 'bg-clay' : 'bg-mist'
                    }`}
                  />
                )}
                {/* círculo */}
                <div
                  className={`relative z-10 flex h-9 w-9 items-center justify-center rounded-full border-2 text-sm transition-colors duration-300 ${
                    i < currentStep || (i === currentStep && order.status === 'delivered')
                      ? 'border-clay bg-clay text-paper'
                      : i === currentStep
                        ? 'bg-white border-clay text-clay shadow-sm dark:bg-warm'
                        : 'bg-white border-mist text-faint dark:bg-warm'
                  }`}
                >
                  {i < currentStep || (i === currentStep && order.status === 'delivered') ? (
                    <IconCheck size={12} strokeWidth={3} strokeLinejoin="miter" />
                  ) : (
                    <StepIcon status={step.status} active={i === currentStep} />
                  )}
                </div>
                {/* label */}
                <span
                  className={`mt-2 px-1 text-center text-[11px] leading-tight ${
                    i <= currentStep ? 'font-medium text-ink' : 'text-faint'
                  }`}
                >
                  {step.label}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </>
  );
}
