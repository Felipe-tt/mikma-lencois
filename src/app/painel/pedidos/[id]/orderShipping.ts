import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { paidOutside } from '@/lib/orders/internalCosts';
import { latePaymentWaiting } from '@/lib/orders/latePayment';
import { callApi } from '@/lib/platform/callApi';
import { carrierNameVendor, isManualDispatch } from '@/lib/shipping/carriers';
import { formatCurrency } from '@/lib/utils/format';

import { confirmDispatch, packageReturning } from '../confirmDispatch';
import { sendPickupReady } from '../pickupReady';
import type { OrderRefunds } from './orderRefunds';
import type { OrderState } from './orderState';

// Chamar e cancelar a entrega, manter ou cancelar o pedido.
export function useOrderShipping({
  setOrder,
  order,
  setUpdating,

  setTrackingCode,
  setDispatchError,
  setCancellingDelivery,
  setCancelDeliveryError,
  setCancellingOrder,
  setKeeping,
  setKeepError,
  setCancelOrderError,
  estornar,
}: OrderState & OrderRefunds) {
  async function dispatchDelivery(forceOverspend = false) {
    if (!order) return;
    const chosen = (order as unknown as { selectedShipping?: { carrier?: string } }).selectedShipping?.carrier;
    if (!forceOverspend && !(await confirmDispatch(chosen ?? 'correios_pac', packageReturning(order)))) return;
    setUpdating(true);
    setDispatchError(null);
    try {
      const carrier =
        (order as unknown as { selectedShipping?: { carrier?: string } }).selectedShipping?.carrier ?? 'correios_pac';
      const { res, data } = await callApi<{ message: string; trackingCode: string }>('/api/delivery', {
        method: 'POST',
        body: { orderId: order.id, carrier, ...(forceOverspend ? { forceOverspend: true } : {}) },
      });
      if (!res.ok) {
        // Uber Direct: custo recotado no despacho ficou acima da margem
        // tolerada, o backend bloqueou de propósito. Pergunta ao vendedor
        // se quer confirmar mesmo assim antes de cobrar o cartão.
        if (data.error === 'overspend_confirmation_required') {
          const { confirmed } = await confirmDialog({
            message: 'Custo da Uber Direct acima do cotado no checkout',
            detail: data.message,
            confirmLabel: 'Despachar mesmo assim',
            variant: 'danger',
          });
          if (confirmed) {
            setUpdating(false);
            return dispatchDelivery(true);
          }
          return;
        }
        setDispatchError(data.error || 'Não foi possível despachar este pedido. Tente novamente.');
        return;
      }
      if (data.trackingCode) setTrackingCode(data.trackingCode);
    } catch {
      setDispatchError('Erro de conexão. Verifique sua internet e tente novamente.');
    } finally {
      setUpdating(false);
    }
  }

  async function pickupReady() {
    if (!order) return;
    setUpdating(true);
    await sendPickupReady(order.id);
    setUpdating(false);
  }

  async function cancelDelivery() {
    if (!order) return;
    const { confirmed: hasReason, value: reason } = await confirmDialog({
      message: 'Por que cancelar a entrega?',
      detail: 'Escreva o motivo. Ele fica guardado no histórico do pedido.',
      withInput: true,
      inputPlaceholder: 'Ex: etiqueta gerada com endereço errado',
      confirmLabel: 'Continuar',
    });
    if (!hasReason) return;
    if (!reason?.trim()) {
      await confirmDialog({ message: 'Informe um motivo para cancelar.', alertOnly: true });
      return;
    }
    const carrier = order.delivery?.carrier;
    const { confirmed } = await confirmDialog({
      // Nome da transportadora, não a chave interna ("correios_pac").
      message: `Cancelar a entrega despachada via ${carrier ? carrierNameVendor(carrier) : 'transportadora'}?`,
      detail:
        carrier === 'uber_direct'
          ? 'A corrida será cancelada na Uber e o pedido voltará para Separando.'
          : 'O pedido voltará para Separando e o código de rastreio será removido.',
      confirmLabel: 'Cancelar entrega',
      cancelLabel: 'Não cancelar',
      variant: 'danger',
    });
    if (!confirmed) return;

    setCancellingDelivery(true);
    setCancelDeliveryError(null);
    try {
      const { res, data } = await callApi('/api/delivery', {
        method: 'DELETE',
        body: { orderId: order.id, reason: (reason ?? '').trim() },
      });
      if (!res.ok) {
        setCancelDeliveryError(data.error || 'Não foi possível cancelar a entrega.');
        return;
      }
      setTrackingCode('');
    } catch {
      setCancelDeliveryError('Erro de conexão. Verifique sua internet e tente novamente.');
    } finally {
      setCancellingDelivery(false);
    }
  }

  // Cliente desistiu por engano e avisou a loja: tira o pedido de desistência.
  async function keepOrder() {
    if (!order) return;
    // confirmDialog devolve { confirmed }: antes o teste era no objeto, que
    // é sempre verdadeiro, e tocar em Cancelar mantinha o pedido do mesmo jeito.
    const { confirmed } = await confirmDialog({
      message: 'O cliente quer manter o pedido?',
      detail: 'O aviso sai e o envio volta a ser liberado.',
      confirmLabel: 'Manter o pedido',
    });
    if (!confirmed) return;
    setKeeping(true);
    setKeepError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/desistir`, { method: 'DELETE' });
      if (!res.ok) setKeepError(data.error ?? 'Não foi possível agora.');
    } catch {
      setKeepError('Erro de conexão. Tente novamente.');
    } finally {
      setKeeping(false);
    }
  }

  async function handleCancelOrder() {
    if (!order || order.status === 'cancelled' || order.status === 'delivered') return;
    // Só pedido já pago teve o estoque debitado (pending_payment/payment_expired não).
    // Já com os Correios/Jadlog: o estoque volta quando o pacote voltar.
    const inTransit = order.status === 'shipped' && isManualDispatch(order.delivery?.carrier ?? '');
    const willReturnStock = order.status !== 'pending_payment' && order.status !== 'payment_expired' && !inTransit;
    // Pago pela AbacatePay: confirmar o cancelamento já devolve o dinheiro.
    const paid = !!order.payment.paidAt && order.totalCents > 0;
    // Já devolvido (direto na AbacatePay ou contestação): não estorna de novo.
    const refunded = order.payment.refundStatus === 'done';
    // PIX pago depois de vencer: o dinheiro entrou, também volta agora.
    const late = latePaymentWaiting(order.payment) && order.payment.refundStatus !== 'processing';
    const refundsHere = !refunded && (late || (paid && !paidOutside(order.payment)));
    const total = formatCurrency(order.totalCents);
    let refundText = '';
    if (refunded) refundText = 'O dinheiro já foi devolvido ao cliente. ';
    else if (refundsHere) {
      refundText = `Os ${total} voltam para o cliente pela AbacatePay, no mesmo meio do pagamento. `;
    } else if (paid) {
      refundText = `O cliente pagou ${total} por fora: devolva pelo mesmo meio e marque como devolvido. `;
    }
    const { confirmed, value: reason } = await confirmDialog({
      message: refundsHere ? `Cancelar e estornar ${total}?` : 'Cancelar este pedido?',
      detail: `${willReturnStock ? 'O estoque será devolvido. ' : ''}${inTransit ? 'O pacote já está com a transportadora: as peças voltam ao estoque quando você marcar que ele chegou de volta. ' : ''}${refundText}${paid || late ? 'O cliente recebe um e-mail avisando. ' : ''}Esta ação não tem como desfazer.`,
      withInput: true,
      inputPlaceholder: 'Motivo, o cliente vai ver (opcional)',
      confirmLabel: refundsHere ? 'Cancelar e estornar' : 'Cancelar pedido',
      cancelLabel: 'Não cancelar',
      variant: 'danger',
    });
    if (!confirmed) return;
    setCancellingOrder(true);
    setCancelOrderError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/admin-cancel`, {
        method: 'POST',
        body: { reason: (reason ?? '').trim() || 'Cancelado pelo lojista' },
      });
      if (!res.ok) {
        setCancelOrderError(data.error ?? 'Erro ao cancelar pedido');
        return;
      }
      setOrder(prev => (prev ? { ...prev, status: 'cancelled' } : prev));
      if (refundsHere) await estornar();
      if (data.uberCancelFailed) {
        setCancelOrderError(
          'Pedido cancelado, mas a corrida na Uber não pôde ser cancelada automaticamente. Cancele pelo app da Uber.',
        );
      }
      if (data.prePostagemCancelFailed) {
        setCancelOrderError(
          'Pedido cancelado, mas os Correios não cancelaram a etiqueta agora. Se a coleta passar, não entregue o pacote.',
        );
      }
    } catch {
      setCancelOrderError(
        refundsHere
          ? 'A internet falhou no meio. Se o pedido aparecer cancelado, o dinheiro ainda não voltou: use o botão Estornar desta página.'
          : 'A internet falhou no meio. Confira se o pedido já aparece cancelado antes de tentar de novo.',
      );
    } finally {
      setCancellingOrder(false);
    }
  }

  // Pacote de pedido cancelado voltou para a loja: as peças entram no estoque.
  return { dispatchDelivery, pickupReady, cancelDelivery, keepOrder, handleCancelOrder };
}

export type OrderShipping = ReturnType<typeof useOrderShipping>;
