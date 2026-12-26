import { confirmDialog } from '@/components/ui/ConfirmDialog';

/**
 * "Cliente retirou" e "Chamar motoboy" iam direto com um toque: o primeiro
 * dá o pedido como entregue e manda e-mail ao cliente, o segundo chama (e
 * paga) a corrida. Nenhum dos dois volta atrás, então pergunta antes.
 */
export async function confirmDispatch(carrier: string | null | undefined): Promise<boolean> {
  if (carrier === 'pickup') {
    const { confirmed } = await confirmDialog({
      message: 'O cliente já levou o pedido?',
      detail: 'O pedido fica como entregue e o cliente recebe um e-mail avisando.',
      confirmLabel: 'Sim, já levou',
      cancelLabel: 'Ainda não',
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
