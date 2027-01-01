import { confirmDialog } from '@/components/ui/ConfirmDialog';
import type { Order } from '@/types';

/** Ninguém recebeu e a Uber ainda está trazendo o pacote de volta para a loja. */
export function packageReturning(order: Pick<Order, 'delivery'> | null | undefined): boolean {
  const status = order?.delivery?.uberReturn?.status;
  return !!status && status !== 'delivered' && status !== 'canceled';
}

/**
 * "Cliente retirou" e "Chamar motoboy" iam direto com um toque: o primeiro
 * dá o pedido como entregue e manda e-mail ao cliente, o segundo chama (e
 * paga) a corrida. Nenhum dos dois volta atrás, então pergunta antes.
 */
export async function confirmDispatch(carrier: string | null | undefined, returning = false): Promise<boolean> {
  if (carrier === 'pickup') {
    const { confirmed } = await confirmDialog({
      message: 'O cliente já levou o pedido?',
      detail: 'O pedido fica como entregue e o cliente recebe um e-mail avisando.',
      confirmLabel: 'Sim, já levou',
      cancelLabel: 'Ainda não',
    });
    return confirmed;
  }
  if (carrier === 'uber_direct' && returning) {
    const { confirmed } = await confirmDialog({
      message: 'O pacote ainda está voltando para a loja',
      detail: 'O motoboy novo pode chegar antes dele, e a corrida é cobrada. Chame só se já tiver outro pacote pronto.',
      confirmLabel: 'Chamar mesmo assim',
      cancelLabel: 'Esperar o pacote',
      variant: 'danger',
    });
    return confirmed;
  }
  if (carrier === 'uber_direct') {
    const { confirmed } = await confirmDialog({
      message: 'Chamar o motoboy agora?',
      detail: 'A Uber manda alguém buscar o pacote em poucos minutos e cobra a corrida. Chame com o pacote já fechado.',
      confirmLabel: 'Chamar motoboy',
      cancelLabel: 'Ainda não',
    });
    return confirmed;
  }
  return true;
}
