import Link from 'next/link';

import { RefundedMoney } from '@/components/panel/RefundedMoney';
import { ReturnInvoices } from '@/components/panel/ReturnInvoices';
import { RiskCard } from '@/components/panel/RiskCard';
import { paidOutside } from '@/lib/orders/internalCosts';
import { replacementState, type ReplacementState } from '@/lib/returns/replacementState';

import { formatDateTime } from './orderLabels';
import type { OrderPageModel } from './orderModel';

/** O que fazer com o pedido da peça nova de uma troca. */
function exchangeAdvice(state: ReplacementState, waitingPieces: boolean, cancelled: boolean): string {
  if (cancelled) return 'Este pedido foi cancelado. Veja como ficou a troca em Trocas.';
  if (waitingPieces) return 'Não envie ainda: espere as peças antigas chegarem e conclua a troca em Trocas.';
  if (state === 'aguardando') return 'Peças antigas conferidas. Envie só depois que o cliente pagar.';
  return state === 'pago' ? 'Peças antigas conferidas: pode enviar.' : 'Peças antigas conferidas.';
}

// Avisos do pedido: dinheiro devolvido, troca, desistência, risco, contestação e pagamento em dobro.
export function OrderAlerts({ f }: { f: OrderPageModel }) {
  const {
    user,

    order,
    refunding,
    refundError,
    cancellingOrder,
    keeping,
    keepError,
    refundDuplicate,
    keepOrder,
    handleCancelOrder,
  } = f;
  return (
    <>
      {/* ── Todo dinheiro que voltou ao cliente (cancelamento, devolução, troca) ── */}
      <RefundedMoney order={order as unknown as Parameters<typeof RefundedMoney>[0]['order']} />
      <ReturnInvoices orderId={order.id} />

      {/* ── Peça nova de troca: só envia depois de conferir as peças antigas ── */}
      {(() => {
        const exchange = (order as { troca?: { origemOrderId: string; aguardandoPecas?: boolean } }).troca;
        if (!exchange) return null;
        const cancelled = order.status === 'cancelled';
        return (
          <div
            className={`rounded-2xl px-5 py-4 ${exchange.aguardandoPecas && !cancelled ? 'border-2 border-amber-300 bg-amber-50' : 'border border-mist bg-warm'}`}
          >
            <p className="text-[15px] font-semibold text-ink sm:text-[13px]">Peça nova de troca</p>
            <p className="mt-0.5 text-[15px] text-mid sm:text-[12.5px]">
              Troca do{' '}
              <Link
                href={`/painel/pedidos/${exchange.origemOrderId}`}
                className="text-clay underline underline-offset-2"
              >
                pedido #{exchange.origemOrderId.slice(-8).toUpperCase()}
              </Link>
              . {exchangeAdvice(replacementState(order), !!exchange.aguardandoPecas, cancelled)}
            </p>
          </div>
        );
      })()}

      {/* ── Cliente desistiu da compra pelo site (CDC, art. 49) ── */}
      {order.cancelRequest && order.status !== 'cancelled' && (
        <div role="alert" className="rounded-2xl border-2 border-red-400 bg-red-50 px-5 py-4">
          <p className="mb-1 text-[15px] font-bold text-ink sm:text-[14px]">O cliente pediu para desistir da compra</p>
          <p className="text-[15px] leading-relaxed text-ink/80 sm:text-[13px]">
            Pedido feito pelo site em {formatDateTime(order.cancelRequest.at)}. É direito dele: cancele
            {order.payment.refundStatus === 'done'
              ? '. O dinheiro já foi devolvido.'
              : ' e devolva todo o valor, frete incluso.'}
            {order.status === 'shipped'
              ? ' O pedido já saiu: o cliente pode recusar a entrega, e as peças voltam ao estoque quando o pacote chegar.'
              : ' Não envie.'}
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <button
              onClick={handleCancelOrder}
              disabled={cancellingOrder}
              className="w-full rounded-full bg-red-600 px-5 py-2.5 text-[15px] font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50 sm:w-auto sm:text-[13px]"
            >
              {cancellingOrder
                ? 'Cancelando…'
                : order.payment.paidAt && order.payment.refundStatus !== 'done' && !paidOutside(order.payment)
                  ? 'Cancelar e estornar'
                  : 'Cancelar pedido'}
            </button>
            <button
              onClick={keepOrder}
              disabled={cancellingOrder || keeping}
              className="border bg-white w-full rounded-full border-red-300 px-5 py-2.5 text-[15px] font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50 sm:w-auto sm:text-[13px]"
            >
              {keeping ? 'Liberando…' : 'Cliente quer manter o pedido'}
            </button>
          </div>
          {keepError && (
            <p role="alert" className="mt-2 text-[15px] text-red-600 sm:text-[12px]">
              {keepError}
            </p>
          )}
        </div>
      )}

      {/* ── Detector de golpe (ver src/lib/orders/risk.ts) ── */}
      {/* O alerta de risco serve para decidir se despacha: depois do envio só ocupa espaço. */}
      {order.status !== 'shipped' && order.status !== 'delivered' && <RiskCard order={order} user={user} />}

      {/* ── Contestação (chargeback/MED) aberta pelo cliente ── */}
      {order.payment.dispute && (
        <div
          role={order.payment.dispute.state === 'open' ? 'alert' : undefined}
          className={`rounded-2xl px-5 py-4 ${order.payment.dispute.state === 'open' ? 'border-2 border-red-400 bg-red-50' : 'border border-mist bg-warm'}`}
        >
          <p className="mb-1 text-[15px] font-bold text-ink sm:text-[14px]">
            {order.payment.dispute.state === 'open'
              ? order.payment.dispute.chargeId
                ? 'Cobrança em dobro contestada pelo cliente'
                : 'Pagamento contestado pelo cliente'
              : order.payment.dispute.state === 'lost'
                ? 'Contestação perdida: o valor voltou para o cliente'
                : 'Contestação encerrada a favor da loja'}
          </p>
          <p className="text-[15px] leading-relaxed text-ink/80 sm:text-[13px]">
            {order.payment.dispute.state === 'open'
              ? order.payment.dispute.chargeId
                ? `O cliente contestou a cobrança paga a mais (id ${order.payment.dispute.chargeId.slice(-8)}), não a do pedido. O pedido pode ser enviado. Responda pelo painel da AbacatePay mostrando que a cobrança em dobro foi devolvida.`
                : 'Não envie o pedido até resolver. Responda à contestação pelo painel da AbacatePay, com nota e comprovantes.'
              : `Atualizado em ${formatDateTime(order.payment.dispute.at)}.`}
            {order.payment.dispute.reason && order.payment.dispute.reason !== 'Dispute created'
              ? ` Motivo: ${order.payment.dispute.reason}`
              : ''}
          </p>
        </div>
      )}

      {/* ── Cliente pagou o mesmo pedido duas vezes ── */}
      {(() => {
        const refunded = order.payment.duplicateRefundedTxIds ?? [];
        const pending = (order.payment.duplicateTxIds ?? []).filter(id => !refunded.includes(id));
        if (!pending.length) return null;
        return (
          <div role="alert" className="rounded-2xl border-2 border-red-400 bg-red-50 px-5 py-4">
            <p className="mb-1 text-[15px] font-bold text-ink sm:text-[14px]">
              {pending.length > 1
                ? `O cliente pagou este pedido ${pending.length + 1} vezes`
                : 'O cliente pagou este pedido duas vezes'}
            </p>
            <p className="text-[15px] leading-relaxed text-ink/80 sm:text-[13px]">
              O pedido já estava pago quando chegou outro pagamento. Estorne a cobrança a mais: o pedido continua pago e
              o cliente recebe de volta só o que pagou em dobro.
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {pending.map(id => (
                <button
                  key={id}
                  onClick={() => refundDuplicate(id)}
                  disabled={refunding}
                  className="w-full rounded-full bg-red-600 px-5 py-2.5 text-[15px] font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50 sm:w-auto sm:text-[13px]"
                >
                  {refunding ? 'Estornando…' : `Estornar cobrança em dobro (${id.slice(-8)})`}
                </button>
              ))}
            </div>
            {refundError && (
              <p role="alert" className="mt-2 text-[15px] text-red-600 sm:text-[12px]">
                {refundError}
              </p>
            )}
          </div>
        );
      })()}
    </>
  );
}
