import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { callApi } from '@/lib/platform/callApi';

import { STATUS_NEXT, COPY_MSG } from './orderLabels';
import type { OrderState } from './orderState';

// Copiar, pagamento de teste, pagamento marcado à mão e avanço de status.
export function useOrderPayments({
  id,

  order,
  setUpdating,
  trackingCode,
  copyWithStatus,
  setSimulatingPayment,
  setSimulatePaymentError,
  setMarkingPaid,
  setMarkPaidError,
}: OrderState) {
  async function copy(text: string, key: string) {
    if (!(await copyWithStatus(text, key, { ok: COPY_MSG[key] ?? 'Copiado' }))) {
      void confirmDialog({ message: 'Não deu para copiar.', detail: text, alertOnly: true });
    }
  }

  async function simulatePayment() {
    if (!order) return;
    const { confirmed } = await confirmDialog({
      message: 'Simular pagamento deste PIX?',
      detail:
        'Isso confirma o pedido como pago sem nenhum PIX real. Só funciona porque este pedido foi criado em modo de teste; nunca aparece em pedidos reais.',
      confirmLabel: 'Simular pagamento',
    });
    if (!confirmed) return;

    setSimulatingPayment(true);
    setSimulatePaymentError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${id}/simulate-payment`, { method: 'POST' });
      if (!res.ok) {
        setSimulatePaymentError(data.error ?? 'Não foi possível simular o pagamento.');
        return;
      }
      // O webhook real da AbacatePay confirma o pedido em alguns segundos;
      // o listener onSnapshot já ativo na página atualiza a tela sozinho
      // quando isso acontecer, sem precisar de refresh manual.
    } catch {
      setSimulatePaymentError('Erro de conexão. Verifique sua internet e tente novamente.');
    } finally {
      setSimulatingPayment(false);
    }
  }

  async function markPaidManually() {
    if (!order) return;
    const { confirmed: hasNote, value: note } = await confirmDialog({
      message: 'Confirmar pagamento por fora',
      detail:
        'Descreva como o cliente pagou (aparece no registro do pedido, pra você lembrar depois). Ex: "Dinheiro na retirada", "Transferência direto pro vendedor", "Combinado por WhatsApp".',
      withInput: true,
      inputPlaceholder: 'Como o cliente pagou?',
      confirmLabel: 'Continuar',
    });
    if (!hasNote || !note?.trim()) {
      if (hasNote) await confirmDialog({ message: 'Descreva como o pagamento foi feito.', alertOnly: true });
      return;
    }

    const { confirmed } = await confirmDialog({
      message: 'Marcar este pedido como pago?',
      detail: `"${note.trim()}" — isso confirma o pedido, debita o estoque e envia o e-mail de confirmação pro cliente, exatamente como um pagamento pela AbacatePay. Use só quando o dinheiro já estiver garantido.`,
      confirmLabel: 'Marcar como pago',
      variant: 'danger',
    });
    if (!confirmed) return;

    setMarkingPaid(true);
    setMarkPaidError(null);
    try {
      const send = (force: boolean) =>
        callApi(`/api/orders/${id}/mark-paid-manually`, { method: 'POST', body: { note: note.trim(), force } });
      let { res, data } = await send(false);
      // PIX expirado: a reserva já tinha sido liberada e o item pode ter
      // sido vendido pra outra pessoa nesse meio tempo.
      if (res.status === 409 && data.code === 'INSUFFICIENT_STOCK') {
        const { confirmed: force } = await confirmDialog({
          message: 'Estoque insuficiente',
          detail:
            'O PIX deste pedido venceu e a reserva foi liberada. Parte dos itens já não tem estoque livre (pode ter sido vendida pra outro cliente). Se confirmar, o estoque fica negativo e você precisa repor ou ajustar outro pedido.',
          confirmLabel: 'Marcar como pago mesmo assim',
          variant: 'danger',
        });
        if (!force) return;
        ({ res, data } = await send(true));
      }
      if (!res.ok) {
        setMarkPaidError(data.error ?? 'Não foi possível confirmar o pagamento.');
        return;
      }
      // onSnapshot já ativo na página atualiza a tela sozinho.
    } catch {
      setMarkPaidError('Erro de conexão. Verifique sua internet e tente novamente.');
    } finally {
      setMarkingPaid(false);
    }
  }

  async function advanceStatus() {
    if (!order) return;
    const next = STATUS_NEXT[order.status];
    if (!next) return;

    // Despacho manual (Correios/Jadlog): confirma antes,
    // porque clicar aqui já dispara o e-mail de "pedido enviado" pro cliente,
    // mesmo que o pacote não tenha sido postado de verdade ainda.
    if (order.status === 'preparing' && trackingCode.trim()) {
      const { confirmed } = await confirmDialog({
        message: 'Confirmar despacho?',
        detail: `O cliente recebe o e-mail de "pedido enviado" com o código ${trackingCode.trim()}. Só confirme depois de já ter postado de verdade.`,
        confirmLabel: 'Já postei, confirmar',
      });
      if (!confirmed) return;
    }
    // Entregue não volta atrás e avisa o cliente por e-mail: antes ia com um toque.
    if (order.status === 'shipped') {
      const { confirmed } = await confirmDialog({
        message: 'O cliente já recebeu o pacote?',
        detail: 'O pedido fica como Entregue e o cliente recebe um e-mail avisando.',
        confirmLabel: 'Sim, foi entregue',
        cancelLabel: 'Ainda não',
      });
      if (!confirmed) return;
    }

    setUpdating(true);
    try {
      const { res, data } = await callApi(`/api/orders/${id}/update-status`, {
        method: 'POST',
        body: { fromStatus: order?.status, ...(trackingCode ? { trackingCode } : {}) },
      });
      if (!res.ok) {
        await confirmDialog({
          message: data.error ?? 'Erro ao atualizar status',
          alertOnly: true,
        });
      }
    } catch {
      await confirmDialog({ message: 'Sem conexão. O status não foi alterado, tente de novo.', alertOnly: true });
    } finally {
      setUpdating(false);
    }
  }

  return { copy, simulatePayment, markPaidManually, advanceStatus };
}

export type OrderPayments = ReturnType<typeof useOrderPayments>;
