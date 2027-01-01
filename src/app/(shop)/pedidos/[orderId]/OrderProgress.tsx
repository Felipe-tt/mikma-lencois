import Link from 'next/link';

import { IconCheck } from '@/components/ui/Icon';
import { CARD_REFUSED_NOTE } from '@/lib/orders/constants';
import { customerCancelReason } from '@/lib/orders/customerTimeline';
import { isPickup, isReadyForPickup } from '@/lib/orders/pickupSteps';
import { owedOnCancel, type RefundOrder } from '@/lib/returns/refund';
import { formatCurrency, formatTs } from '@/lib/utils/format';

import { deliveryEstimate } from './deliveryEstimate';
import { StepIcon } from './OrderIcons';
import type { CustomerOrderModel } from './orderModel';
import { whatsLink } from './whatsLink';

// Cancelado (motivo e reembolso) ou a barra de progresso do pedido.
export function OrderProgress({ f }: { f: CustomerOrderModel }) {
  const { order, isCancelled, steps, currentStep } = f;
  const refundedOpen = order.payment.refundStatus === 'done' && ['paid', 'preparing', 'shipped'].includes(order.status);
  return (
    <>
      {/* ── Cancelado: motivo e reembolso (antes só um selo vermelho) ── */}
      {isCancelled &&
        (() => {
          const reason = customerCancelReason(order.timeline);
          // Pago depois de cancelado não tem paidAt: a página negava a cobrança.
          const wasPaid = !!order.payment.paidAt || !!order.payment.lateCaptureTxId;
          const owed = owedOnCancel(order as RefundOrder);
          const credit = order.totalCents === 0;
          const cardRefused = !wasPaid && order.timeline?.some(t => t.note === CARD_REFUSED_NOTE);
          return (
            <div className="border mb-8 rounded-3xl border-red-200 bg-red-50/60 p-5 sm:p-6 dark:border-red-500/30 dark:bg-red-500/10">
              <p className="font-display text-[1.3rem] leading-tight text-ink">Este pedido foi cancelado</p>
              {reason && <p className="mt-1.5 text-[13.5px] leading-relaxed text-mid">{reason}</p>}
              <p className="mt-3 text-[13.5px] leading-relaxed text-ink">
                {!wasPaid || (credit && owed === 0)
                  ? `Nenhuma cobrança foi feita.${cardRefused ? ' O seu carrinho continua como estava.' : ''}`
                  : // Antes dizia "será feito" mesmo com o dinheiro já devolvido.
                    order.payment.refundStatus === 'done'
                    ? `Devolvemos ${formatCurrency(owed)}${order.payment.refundedAt ? ` em ${formatTs(order.payment.refundedAt)}` : ''}${credit ? '' : ', pelo mesmo meio de pagamento'}.${order.payment.method === 'card' ? ' No cartão, o valor pode aparecer só na próxima fatura.' : ''}`
                    : order.payment.refundStatus === 'processing'
                      ? `Estamos devolvendo ${formatCurrency(order.totalCents)} pelo mesmo meio de pagamento.`
                      : credit
                        ? `Os ${formatCurrency(owed)} que você pagou pela peça no pedido anterior são seus: a loja combina com você se voltam por PIX ou viram outra peça.`
                        : `O reembolso de ${formatCurrency(order.totalCents)} será feito pelo mesmo meio de pagamento.`}
              </p>
              <Link href={cardRefused ? '/checkout' : '/produtos'} className="btn-primary mt-5">
                {cardRefused ? 'Tentar outro pagamento' : 'Ver produtos'}
              </Link>
            </div>
          );
        })()}

      {/* ── Dinheiro já devolvido com o pedido ainda aberto ── */}
      {refundedOpen && (
        <div className="border mb-8 rounded-3xl border-amber-200 bg-amber-50/50 p-5 sm:p-6">
          <p className="font-display text-[1.3rem] leading-tight text-ink">O pagamento deste pedido foi devolvido</p>
          <p className="mt-1.5 text-[13.5px] leading-relaxed text-mid">
            {formatCurrency(order.totalCents)}
            {order.payment.refundedAt ? `, em ${formatTs(order.payment.refundedAt)}` : ''}. Se ficou alguma dúvida, fale
            com a loja.
          </p>
        </div>
      )}

      {/* ── Progress bar ─────────────────────────────────────────── */}
      {!isCancelled && !(refundedOpen && order.status !== 'shipped') && (
        <div className="mb-10">
          {/* Steps */}
          <ol className="flex items-start" aria-label="Andamento do pedido">
            {steps.map((step, i) => (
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
          <DeliveryNote f={f} />
          {isPickup(order) && (order.status === 'paid' || order.status === 'preparing') && (
            <p className="mt-5 text-center text-[13.5px] leading-relaxed text-mid">
              {isReadyForPickup(order)
                ? 'Seu pedido está pronto. Retire na loja, no horário de funcionamento, e diga o número:'
                : 'Avisamos por e-mail quando estiver pronto para retirar na loja. Número do pedido:'}{' '}
              <span className="font-medium text-ink">#{order.id.slice(-8).toUpperCase()}</span>.
            </p>
          )}
        </div>
      )}
    </>
  );
}

/**
 * Quando chega, logo abaixo das etapas (antes a data só aparecia no e-mail).
 * Passou do dia: diz o que fazer, com o WhatsApp já falando do pedido.
 */
function DeliveryNote({ f }: { f: CustomerOrderModel }) {
  const { order, now, storeWa, useCorreiosTracking } = f;
  if (now === null) return null;
  const eta = deliveryEstimate(order, now);
  if (!eta) return null;
  if (!eta.late) {
    // A caminho pelos Correios: o rastreio já mostra a previsão deles.
    if (useCorreiosTracking) return null;
    return (
      <p className="mt-5 text-center text-[13.5px] text-mid">
        Previsão de entrega: <span className="font-medium text-ink">até {eta.label}</span>.
      </p>
    );
  }
  const wa = whatsLink(
    storeWa,
    order.id,
    id => `Olá! O pedido #${id} passou da previsão de entrega e ainda não chegou.`,
  );
  return (
    <div className="mt-5 rounded-2xl bg-warm/60 px-4 py-3.5 text-[13.5px] leading-relaxed text-ink">
      <p>
        A previsão era até {eta.label}, e o pedido ainda não chegou. Fale com a gente que vemos onde ele está.
        {order.status === 'shipped' && ' Se ele já chegou, toque em "Já recebi meu pedido".'}
      </p>
      {wa && (
        <a
          href={wa}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 inline-flex min-h-11 items-center font-semibold text-clay underline underline-offset-2 transition-colors hover:text-clay-d"
        >
          Falar com a loja no WhatsApp
          <span className="sr-only">(abre em outra aba)</span>
        </a>
      )}
    </div>
  );
}
