import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { callApi } from '@/lib/platform/callApi';

/**
 * Retirada na loja: avisa o cliente que o pedido está pronto. A tela muda sozinha, e
 * os avisos não seguram o botão em "Salvando…".
 */
export async function sendPickupReady(orderId: string): Promise<void> {
  try {
    const { res, data } = await callApi<{ emailed: boolean }>(`/api/orders/${orderId}/pickup-ready`, {
      method: 'POST',
    });
    if (!res.ok) {
      void confirmDialog({ message: data.error ?? 'Não deu para avisar agora. Tente de novo.', alertOnly: true });
    } else if (!data.emailed) {
      void confirmDialog({
        message: 'O e-mail não saiu.',
        detail: 'O pedido ficou como pronto, mas avise o cliente pelo WhatsApp.',
        alertOnly: true,
      });
    }
  } catch {
    void confirmDialog({ message: 'Sem conexão. Tente de novo.', alertOnly: true });
  }
}
