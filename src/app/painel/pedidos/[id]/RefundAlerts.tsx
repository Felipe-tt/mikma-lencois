import { useNow } from '@/lib/hooks/useClientOnly';
import { REFUND_CLAIM_MS } from '@/lib/orders/constants';
import { paidOutside } from '@/lib/orders/internalCosts';
import { exchangeCredit, type RefundOrder } from '@/lib/returns/refund';
import { formatCurrency } from '@/lib/utils/format';

import { formatDateTime } from './orderLabels';
import type { OrderPageModel } from './orderModel';

// Pagamento depois do cancelamento, estoque esperando a volta e estorno pendente.
export function RefundAlerts({ f }: { f: OrderPageModel }) {
  const { order, refunding, refundError, restocking, restockError, reporEstoque, refundViaAbacate, markRefunded } = f;
  const now = useNow();
  const processing = order.payment.refundStatus === 'processing';
  // A AbacatePay não respondeu: passado o prazo da trava, o botão volta. Antes
  // ficava em "Estorno em andamento…" para sempre.
  const stuck = processing && now !== null && now - (order.payment.refundClaimAt ?? 0) > REFUND_CLAIM_MS;
  // Peças antigas ainda com o cliente: não há valor delas para devolver.
  const waitingPieces = !!(order as { troca?: { aguardandoPecas?: boolean } }).troca?.aguardandoPecas;
  const refundLabel = () => {
    if (refunding) return 'Estornando…';
    if (stuck) return 'Tentar o estorno de novo';
    return processing ? 'Estorno em andamento…' : `Estornar ${formatCurrency(order.totalCents)} pela AbacatePay`;
  };
  const stuckHint = stuck && (
    <p className="mt-2 text-[15px] leading-relaxed text-ink/80 sm:text-[13px]">
      A AbacatePay não respondeu ao último pedido de estorno. Confira lá se o valor já voltou antes de tentar de novo.
    </p>
  );
  return (
    <>
      {/* ── Pagamento recebido com o pedido já cancelado/expirado ── */}
      {order.payment.lateCaptureTxId && !order.payment.paidAt && order.payment.refundStatus !== 'done' && (
        <div role="alert" className="rounded-2xl border-2 border-red-400 bg-red-50 px-5 py-4">
          <p className="mb-1 text-[15px] font-bold text-ink sm:text-[14px]">
            Pagamento recebido depois do {order.status === 'payment_expired' ? 'vencimento' : 'cancelamento'}
          </p>
          <p className="text-[15px] leading-relaxed text-ink/80 sm:text-[13px]">
            O cliente pagou {formatCurrency(order.totalCents)}
            {order.payment.lateCaptureAt ? ` em ${formatDateTime(order.payment.lateCaptureAt)}` : ''}, mas o pedido já
            estava {order.status === 'payment_expired' ? 'com o PIX vencido' : 'cancelado'}.
            {order.status === 'payment_expired'
              ? ' Se ainda tiver os itens, marque como pago logo abaixo, em Pagamento. Se não, devolva o valor ao cliente.'
              : ' Devolva o valor ao cliente pelo mesmo meio de pagamento.'}
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <button
              onClick={refundViaAbacate}
              disabled={refunding || (processing && !stuck)}
              className="w-full rounded-full bg-red-600 px-5 py-2.5 text-[15px] font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50 sm:w-auto sm:text-[13px]"
            >
              {refundLabel()}
            </button>
            <button
              onClick={markRefunded}
              disabled={refunding}
              className="border bg-white w-full rounded-full border-red-300 px-5 py-2.5 text-[15px] font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50 sm:w-auto sm:text-[13px]"
            >
              Já devolvi por fora
            </button>
          </div>
          {stuckHint}
          {refundError && (
            <p role="alert" className="mt-2 text-[15px] text-red-600 sm:text-[12px]">
              {refundError}
            </p>
          )}
        </div>
      )}

      {/* ── Cancelado com o pacote na transportadora: estoque espera a volta ── */}
      {order.status === 'cancelled' && order.restockPending && (
        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 px-5 py-4">
          <p className="mb-1 text-[15px] font-bold text-ink sm:text-[14px]">As peças ainda não voltaram ao estoque</p>
          <p className="text-[15px] leading-relaxed text-ink/80 sm:text-[13px]">
            O pedido foi cancelado com o pacote já com a transportadora. Quando ele chegar de volta na loja, confira as
            peças e devolva ao estoque.
          </p>
          <button
            onClick={reporEstoque}
            disabled={restocking}
            className="mt-3 w-full rounded-full bg-ink px-5 py-2.5 text-[15px] font-semibold text-paper transition-colors hover:bg-ink/80 disabled:opacity-50 sm:w-auto sm:text-[13px]"
          >
            {restocking ? 'Devolvendo…' : 'Pacote voltou: devolver ao estoque'}
          </button>
          {restockError && (
            <p role="alert" className="mt-2 text-[15px] text-red-600 sm:text-[12px]">
              {restockError}
            </p>
          )}
        </div>
      )}

      {/* ── Peça nova de uma troca, cancelada: o resto foi pago no pedido anterior ── */}
      {order.status === 'cancelled' &&
        !!order.payment.paidAt &&
        !waitingPieces &&
        exchangeCredit(order as RefundOrder) > 0 && (
          <div className="border border-mist rounded-2xl bg-warm px-5 py-3.5 text-[15px] leading-relaxed text-ink sm:text-[13px]">
            <span className="font-semibold">Este pedido é a peça nova de uma troca.</span> O cliente também pagou{' '}
            {formatCurrency(exchangeCredit(order as RefundOrder))} por ela no pedido anterior, e o estorno daqui não
            inclui esse valor.{' '}
            {order.totalCents === 0 && order.payment.refundStatus === 'done'
              ? 'Já foi devolvido.'
              : 'Combine com ele outra peça ou devolva por PIX.'}
            {order.totalCents === 0 && order.payment.refundStatus !== 'done' && (
              <button
                onClick={markRefunded}
                disabled={refunding}
                className="mt-3 block w-full rounded-full bg-ink px-5 py-2.5 text-[15px] font-semibold text-paper transition-colors hover:bg-ink/80 disabled:opacity-50 sm:w-auto sm:text-[13px]"
              >
                Já devolvi ao cliente
              </button>
            )}
            {order.totalCents === 0 && refundError && (
              <p role="alert" className="mt-2 text-[15px] text-red-600 sm:text-[12px]">
                {refundError}
              </p>
            )}
          </div>
        )}

      {/* ── Pedido pago e cancelado: estorno pendente ── */}
      {order.status === 'cancelled' &&
        order.payment.paidAt &&
        order.totalCents > 0 &&
        (order.payment.refundStatus === 'done' ? (
          <div className="border border-mist rounded-2xl bg-warm px-5 py-3.5 text-[15px] text-mid sm:text-[13px]">
            <span className="font-semibold text-ink">{formatCurrency(order.totalCents)} devolvidos ao cliente</span>
            {order.payment.refundedAt ? ` em ${formatDateTime(order.payment.refundedAt)}` : ''}.
          </div>
        ) : (
          <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 px-5 py-4">
            <p className="mb-1 text-[15px] font-bold text-ink sm:text-[14px]">
              Devolva {formatCurrency(order.totalCents)} ao cliente
            </p>
            <p className="text-[15px] leading-relaxed text-ink/80 sm:text-[13px]">
              {paidOutside(order.payment)
                ? 'Este pedido foi pago por fora da AbacatePay e depois cancelado. Devolva pelo mesmo meio e marque aqui quando terminar.'
                : `Este pedido foi pago (${order.payment.method === 'pix' ? 'PIX' : 'cartão'}) e depois cancelado. O estorno pela AbacatePay devolve o valor inteiro pelo mesmo meio de pagamento.`}
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              {!paidOutside(order.payment) && (
                <button
                  onClick={refundViaAbacate}
                  disabled={refunding || (processing && !stuck)}
                  className="w-full rounded-full bg-ink px-5 py-2.5 text-[15px] font-semibold text-paper transition-colors hover:bg-ink/80 disabled:opacity-50 sm:w-auto sm:text-[13px]"
                >
                  {refundLabel()}
                </button>
              )}
              <button
                onClick={markRefunded}
                disabled={refunding}
                className={`w-full rounded-full px-5 py-2.5 text-[15px] font-semibold transition-colors disabled:opacity-50 sm:w-auto sm:text-[13px] ${paidOutside(order.payment) ? 'bg-ink text-paper hover:bg-ink/80' : 'border bg-paper border-mist-d text-ink hover:bg-warm'}`}
              >
                {paidOutside(order.payment) ? 'Marcar estorno como feito' : 'Já devolvi por fora'}
              </button>
            </div>
            {stuckHint}
            {refundError && (
              <p role="alert" className="mt-2 text-[15px] text-red-600 sm:text-[12px]">
                {refundError}
              </p>
            )}
          </div>
        ))}
    </>
  );
}
