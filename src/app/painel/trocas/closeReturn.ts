import { doc, getDoc } from 'firebase/firestore';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { db } from '@/lib/firebase/db';
import { callApi } from '@/lib/platform/callApi';
import { CLOSED_NOTE } from '@/lib/returns/returnStatus';
import type { ReturnRequest } from '@/types';

import { extras } from './ReturnCard';

const stop = async (message: string, detail: string) => {
  await confirmDialog({ message, detail, alertOnly: true });
  return null;
};

/** Pedido da peça nova: sem pagar, é cancelado aqui; o resto a pessoa resolve nele antes. */
async function freeReplacement(orderId: string | undefined): Promise<'ok' | null> {
  if (!orderId) return 'ok';
  const order = (await getDoc(doc(db, 'orders', orderId))).data();
  const status = order?.status as string | undefined;
  if (!status || status === 'cancelled') return 'ok';
  if (status === 'shipped' || status === 'delivered') {
    return stop('A peça nova já foi enviada.', 'Espere as peças antigas voltarem para concluir a troca.');
  }
  // Troca sem diferença nasce paga, com R$ 0,00: nada a devolver, cancela aqui também.
  const noMoney = status === 'pending_payment' || status === 'payment_expired' || order?.totalCents === 0;
  if (!noMoney) {
    return stop('Cancele antes o pedido da peça nova.', 'Abra "pedido da peça nova" neste cartão e toque em Cancelar.');
  }
  const { res, data } = await callApi(`/api/orders/${orderId}/admin-cancel`, {
    method: 'POST',
    body: { reason: 'Troca encerrada' },
  });
  return res.ok ? 'ok' : stop('Não deu para encerrar agora.', data.error ?? 'Tente de novo.');
}

/**
 * Aprovada e as peças não vêm mais: o cliente desistiu ou a loja aprovou sem
 * querer. Antes a única saída era Concluir, que devolve o dinheiro. Pergunta,
 * tira do caminho o pedido da peça nova e devolve o motivo; null = não encerra.
 */
export async function askCloseReturn(r: ReturnRequest): Promise<string | null> {
  const what = r.type === 'troca' ? 'troca' : 'devolução';
  const { confirmed, value } = await confirmDialog({
    message: `Encerrar esta ${what}?`,
    detail:
      'Use quando o cliente desistiu ou não mandou as peças. Nada volta ao estoque e nenhum dinheiro é devolvido. O cliente recebe um e-mail.',
    withInput: true,
    inputPlaceholder: 'Motivo, o cliente vai ver (opcional)',
    confirmLabel: `Encerrar ${what}`,
    cancelLabel: 'Voltar',
    variant: 'danger',
  });
  if (!confirmed) return null;
  // O código dos Correios continuaria valendo, por conta da loja. Vem antes do
  // pedido da peça nova: código se gera de novo, pedido cancelado não volta.
  if (extras(r).reversa) {
    const { res, data } = await callApi(`/api/painel/trocas/${r.id}/reversa`, { method: 'DELETE' });
    if (!res.ok) return stop('Não deu para cancelar o código dos Correios.', data.error ?? 'Tente de novo.');
  }
  if (!(await freeReplacement(extras(r).reenvioOrderId))) return null;
  return value?.trim() || 'As peças não voltaram para a loja.';
}

/** Concluir não tem volta: pergunta sempre, com ou sem dinheiro. */
export async function confirmConclude(r: ReturnRequest, restock: boolean): Promise<boolean> {
  // Concluir já manda o dinheiro de volta (devolução, ou sobra de uma
  // troca por peça mais barata), e isso não tem como desfazer: pede
  // confirmação. Antes um toque sem querer já estornava.
  const refundsMoney = r.type === 'devolucao' || (!!extras(r).reenvioOrderId && (extras(r).saldoCents ?? 0) < 0);
  // Sem dinheiro também pergunta: repõe peças que podem nem ter chegado,
  // avisa o cliente e libera a peça nova.
  const stockText = restock ? 'As peças voltam ao estoque' : 'As peças não voltam ao estoque';
  const { confirmed } = await confirmDialog({
    message: 'As peças chegaram e você conferiu?',
    detail: refundsMoney
      ? `Ao concluir, o dinheiro volta para o cliente na hora. ${stockText}. Não tem como desfazer.`
      : `${stockText}${extras(r).reenvioOrderId ? ', a peça nova fica liberada para envio' : ''} e o cliente recebe um e-mail. Não tem como desfazer.`,
    confirmLabel: refundsMoney ? 'Concluir e devolver o dinheiro' : 'Sim, concluir',
    cancelLabel: 'Ainda não',
    variant: refundsMoney ? 'danger' : undefined,
  });
  return confirmed;
}

export const rejectionFields = (reason: string, closing: boolean) => ({
  motivoRecusa: reason,
  recusadaEm: new Date().toISOString(),
  ...(closing ? { note: CLOSED_NOTE } : {}),
});
