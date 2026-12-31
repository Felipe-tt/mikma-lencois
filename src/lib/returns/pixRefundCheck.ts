import { adminDb } from '@/lib/firebase/admin';
import { getPixTransfer } from '@/lib/payments/abacatepayApi';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { notifySeller } from '@/lib/push/notifySeller';
import { formatCurrency } from '@/lib/utils/format';

import { markReturnPixFailed, type ReturnRefund } from './repository.server';

/**
 * O PIX da devolução sai como "feito" e o banco pode recusar depois. Confere
 * na AbacatePay; recusado, desfaz o registro e avisa a equipe (uma vez).
 */
export async function checkPixRefund(
  returnId: string,
  orderId: string,
  refund: ReturnRefund | undefined,
): Promise<ReturnRefund | null> {
  if (!refund || refund.via !== 'pix' || refund.status !== 'feito' || !refund.transferId) return refund ?? null;
  const r = await getPixTransfer(refund.transferId, !!refund.sandbox);
  if (!r.ok || r.data.status !== 'FAILED') return refund;
  const failed: ReturnRefund = {
    ...refund,
    status: 'falhou',
    motivo: 'O banco recusou o PIX para o CPF do cliente. Devolva por fora e registre.',
  };
  // Transação: duas abas conferindo juntas descontavam o valor duas vezes
  // do pedido. Só quem ainda vê esta transferência como feita desconta.
  const { current, changed } = await markReturnPixFailed(returnId, orderId, refund, failed);
  if (changed) {
    const cents = formatCurrency(refund.cents);
    const short = orderId.slice(-8).toUpperCase();
    await notifyInApp({
      type: 'refund_done',
      message: `O banco recusou a devolução de ${cents} ao cliente do pedido #${short}. Devolva por fora e registre em Trocas.`,
      orderId,
      url: '/painel/trocas',
    }).catch(() => {});
    await notifySeller({
      title: 'O banco recusou uma devolução',
      body: `${cents} do pedido #${short} não chegaram ao cliente. Veja em Trocas.`,
      url: '/painel/trocas',
      data: { orderId, event: 'refund_failed' },
    });
  }
  return current;
}

const WINDOW_MS = 3 * 24 * 60 * 60_000;

/** PIX de devolução dos últimos 3 dias: antes a recusa só aparecia se alguém abrisse a tela de trocas. */
export async function checkRecentPixRefunds(): Promise<{ conferidos: number; recusados: number }> {
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const snap = await adminDb.collection('returns').where('estorno.at', '>=', since).limit(50).get();
  let checked = 0;
  let refused = 0;
  for (const d of snap.docs) {
    const refund = d.get('estorno') as ReturnRefund | undefined;
    if (refund?.via !== 'pix' || refund.status !== 'feito') continue;
    checked++;
    const after = await checkPixRefund(d.id, String(d.get('orderId')), refund).catch(err => {
      console.error('[trocas] conferir PIX da devolução', err instanceof Error ? err.message : err);
      return refund;
    });
    if (after?.status === 'falhou') refused++;
  }
  return { conferidos: checked, recusados: refused };
}
