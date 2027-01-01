import { doc, deleteDoc } from 'firebase/firestore';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { db } from '@/lib/firebase/db';
import { COSTS_COLLECTION, COSTS_DOC } from '@/lib/orders/constants';
import { callApi } from '@/lib/platform/callApi';
import { savedOrQueued } from '@/lib/platform/queuedWrite';
import { owedOnCancel, type RefundOrder } from '@/lib/returns/refund';
import { formatCurrency } from '@/lib/utils/format';

import { hasMoneyHistory } from './orderLabels';
import type { OrderState } from './orderState';

// Estoque de volta, estornos, rastreio corrigido e apagar o pedido.
export function useOrderRefunds({
  id,
  user,
  router,

  order,
  setDeleting,

  setRefunding,
  setRefundError,
  setRestocking,
  setRestockError,
  setCancelDeliveryError,
}: OrderState) {
  async function restock() {
    if (!order) return;
    const { confirmed } = await confirmDialog({
      message: 'O pacote voltou para a loja?',
      detail:
        'Confira se as peças estão todas no pacote e em bom estado. Elas voltam ao estoque e ficam à venda de novo.',
      confirmLabel: 'Devolver ao estoque',
    });
    if (!confirmed) return;
    setRestocking(true);
    setRestockError(null);
    try {
      const { res, data } = await callApi(`/api/painel/pedidos/${order.id}/repor-estoque`, { method: 'POST' });
      if (!res.ok) setRestockError(data.error ?? 'Não foi possível devolver ao estoque agora.');
    } catch {
      setRestockError('Erro de conexão. Tente de novo.');
    } finally {
      setRestocking(false);
    }
  }

  // Estorno pela AbacatePay (valor total). Pagamento por fora não passa por
  // ela: nesse caso o painel só oferece o "Já devolvi por fora".
  async function refundViaAbacate() {
    if (!order) return;
    const { confirmed } = await confirmDialog({
      message: `Estornar ${formatCurrency(order.totalCents)} pela AbacatePay?`,
      detail: 'O valor inteiro volta para o cliente pelo mesmo meio de pagamento. Não tem como desfazer.',
      confirmLabel: 'Estornar agora',
      cancelLabel: 'Não estornar',
      variant: 'danger',
    });
    if (!confirmed) return;
    await refund();
  }

  async function refund() {
    if (!order) return;
    setRefunding(true);
    setRefundError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/refund`, { method: 'POST', body: {} });
      if (!res.ok) setRefundError(data.error ?? 'Não foi possível estornar.');
    } catch {
      setRefundError('Erro de conexão. Confira na AbacatePay antes de tentar de novo.');
    } finally {
      setRefunding(false);
    }
  }

  // Cobrança paga em dobro: estorna só ela, o pedido segue pago.
  async function refundDuplicate(chargeId: string) {
    if (!order) return;
    const { confirmed } = await confirmDialog({
      message: 'Estornar a cobrança em dobro pela AbacatePay?',
      detail:
        'O valor dessa cobrança volta para o cliente pelo mesmo meio de pagamento. O pedido continua pago. Não tem como desfazer.',
      confirmLabel: 'Estornar agora',
      cancelLabel: 'Não estornar',
      variant: 'danger',
    });
    if (!confirmed) return;
    setRefunding(true);
    setRefundError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/refund-duplicate`, {
        method: 'POST',
        body: { chargeId },
      });
      if (!res.ok) setRefundError(data.error ?? 'Não foi possível estornar.');
    } catch {
      setRefundError('Erro de conexão. Confira na AbacatePay antes de tentar de novo.');
    } finally {
      setRefunding(false);
    }
  }

  async function markRefunded() {
    if (!order) return;
    const { confirmed, value: note } = await confirmDialog({
      message: 'Marcar o estorno como feito?',
      detail: `Confirme só depois de devolver ${formatCurrency(owedOnCancel(order as RefundOrder))} ao cliente. Fica registrado no histórico do pedido.`,
      withInput: true,
      inputPlaceholder: 'Como foi devolvido (opcional)',
      confirmLabel: 'Estorno feito',
    });
    if (!confirmed) return;
    setRefunding(true);
    setRefundError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/mark-refunded`, {
        method: 'POST',
        body: { note: (note ?? '').trim() || undefined },
      });
      if (!res.ok) setRefundError(data.error ?? 'Não foi possível registrar o estorno.');
    } catch {
      setRefundError('Erro de conexão. Tente novamente.');
    } finally {
      setRefunding(false);
    }
  }

  async function fixTrackingCode() {
    if (!order) return;
    const { confirmed, value } = await confirmDialog({
      message: 'Corrigir código de rastreio',
      detail: `Código atual: ${order.delivery?.trackingCode ?? 'nenhum'}. O cliente vê o novo código na página do pedido; nenhum e-mail novo é enviado.`,
      withInput: true,
      inputPlaceholder: 'Novo código de rastreio',
      confirmLabel: 'Salvar código',
    });
    if (!confirmed || !value?.trim()) return;
    setCancelDeliveryError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/tracking-code`, {
        method: 'POST',
        body: { trackingCode: value.trim() },
      });
      if (!res.ok) setCancelDeliveryError(data.error ?? 'Não foi possível corrigir o código.');
    } catch {
      setCancelDeliveryError('Erro de conexão. Tente novamente.');
    }
  }

  const isAdmin = user?.role === 'admin';
  // Vendedor: só cancelado sem dinheiro envolvido (como sempre foi).
  // Admin: qualquer pedido, pelo servidor, que desfaz estoque, cupom e Uber.
  const canDelete = !!order && (isAdmin || (order.status === 'cancelled' && !hasMoneyHistory(order)));

  async function handleDelete() {
    if (!order || !canDelete) return;
    if (order.status === 'pending_payment') {
      await confirmDialog({
        message: 'O cliente ainda pode pagar este pedido.',
        detail: 'Cancele primeiro e depois apague. Assim nenhum pagamento entra sem pedido.',
        alertOnly: true,
      });
      return;
    }
    const active = order.status !== 'cancelled' && order.status !== 'delivered' && order.status !== 'payment_expired';
    const warnings = [
      active ? 'O estoque destes itens volta para a loja.' : null,
      order.status === 'shipped' && order.delivery?.carrier === 'uber_direct'
        ? 'A corrida da Uber será cancelada.'
        : null,
      order.status === 'delivered' ? 'As peças já saíram da loja, então a saída do estoque continua.' : null,
      hasMoneyHistory(order)
        ? `Pedido pago (${formatCurrency(order.totalCents)}): ele some dos relatórios e do controle de estorno. Se precisar devolver, faça por fora.`
        : null,
      'Some todo o rastro do pedido (histórico do estoque, uso do cupom, notificações e trocas). O cliente não recebe e-mail. Esta ação não tem como desfazer.',
    ]
      .filter(Boolean)
      .join(' ');
    const { confirmed } = await confirmDialog({
      message: 'Apagar permanentemente este pedido?',
      detail: warnings,
      confirmLabel: 'Apagar pedido',
      cancelLabel: 'Não apagar',
      variant: 'danger',
    });
    if (!confirmed) return;
    setDeleting(true);
    try {
      if (isAdmin) {
        const { res, data } = await callApi(`/api/orders/${order.id}/admin-delete`, { method: 'POST' });
        if (!res.ok) throw new Error(data.error || 'Não foi possível apagar o pedido. Tente de novo.');
        if (data.prePostagemCancelFailed) {
          await confirmDialog({
            message: 'Pedido apagado, mas a etiqueta dos Correios continua valendo.',
            detail: 'Se a coleta passar, não entregue o pacote.',
            alertOnly: true,
          });
        }
        if (data.uberCancelFailed) {
          await confirmDialog({
            message: 'Pedido apagado, mas a corrida da Uber não pôde ser cancelada. Cancele pelo app da Uber.',
            alertOnly: true,
          });
        }
      } else {
        const how = await savedOrQueued(deleteDoc(doc(db, 'orders', id)));
        deleteDoc(doc(db, 'orders', id, COSTS_COLLECTION, COSTS_DOC)).catch(() => {});
        // Refaz o caixa de frete sem o pedido apagado (o servidor relê os pedidos).
        callApi('/api/painel/shipping-ledger', { method: 'POST' }).catch(() => {});
        if (how === 'queued') {
          await confirmDialog({
            message: 'Sem sinal agora. O pedido some quando a internet voltar.',
            detail: 'Não precisa repetir: deixe o painel aberto.',
            alertOnly: true,
          });
        }
      }
      router.push('/painel/pedidos');
    } catch (err) {
      setDeleting(false);
      await confirmDialog({
        message: err instanceof Error && isAdmin ? err.message : 'Não foi possível apagar o pedido. Tente de novo.',
        alertOnly: true,
      });
    }
  }

  return {
    reporEstoque: restock,
    refundViaAbacate,
    estornar: refund,
    refundDuplicate,
    markRefunded,
    fixTrackingCode,
    isAdmin,
    canDelete,
    handleDelete,
  };
}

export type OrderRefunds = ReturnType<typeof useOrderRefunds>;
