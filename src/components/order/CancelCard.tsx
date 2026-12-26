'use client';

import { useState } from 'react';

import { SessionExpiredLogin } from '@/components/auth/SessionExpiredLogin';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { callApi } from '@/lib/platform/callApi';
import { userMessage } from '@/lib/platform/userMessage';
import { formatCurrency, formatTsDateTime } from '@/lib/utils/format';
import type { Order } from '@/types';

/**
 * "Desistir da compra" no pedido pago que ainda não chegou (CDC, art. 49;
 * Decreto 7.962/2013, art. 5º). O cliente pede aqui, recebe a confirmação
 * por e-mail na hora, e a equipe cancela e devolve o dinheiro.
 */
export function CancelCard({ order }: { order: Order }) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const shipped = order.status === 'shipped';
  const total = formatCurrency(order.totalCents);

  // Desistiu por engano: tira o pedido de desistência (antes de cancelar).
  async function keepOrder() {
    const { confirmed } = await confirmDialog({
      message: 'Manter o pedido?',
      detail: 'O pedido segue normalmente para a entrega.',
      confirmLabel: 'Manter o pedido',
    });
    if (!confirmed) return;
    setSending(true);
    setError('');
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/desistir`, { method: 'DELETE' });
      if (!res.ok) setError(data.error ?? 'Não foi possível agora. Tente de novo.');
    } catch (err) {
      // Sem login aqui o callApi avisa da sessão; não é falta de internet.
      setError(userMessage(err, 'Erro de conexão. Verifique sua internet e tente de novo.'));
    } finally {
      setSending(false);
    }
  }

  async function cancelOrder() {
    const { confirmed } = await confirmDialog({
      message: 'Desistir da compra?',
      detail: `Vamos cancelar o pedido e devolver ${total}, frete incluso, pelo mesmo meio de pagamento.${shipped ? ' O pedido já saiu: se ele chegar, você pode recusar o recebimento.' : ''}`,
      confirmLabel: 'Desistir da compra',
      // "Cancelar" aqui parecia cancelar o pedido (o texto fala em cancelar).
      cancelLabel: 'Manter o pedido',
      variant: 'danger',
    });
    if (!confirmed) return;
    setSending(true);
    setError('');
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/desistir`, { method: 'POST' });
      // Deu certo: o pedido (ao vivo na página) passa a mostrar o aviso abaixo.
      if (!res.ok) setError(data.error ?? 'Não foi possível enviar agora. Tente de novo.');
    } catch (err) {
      setError(userMessage(err, 'Erro de conexão. Verifique sua internet e tente de novo.'));
    } finally {
      setSending(false);
    }
  }

  if (order.cancelRequest) {
    return (
      <section role="status" className="border rounded-2xl border-clay/30 bg-clay/5 p-5">
        <h2 className="font-display mb-2 text-[1.15rem] leading-tight font-normal text-ink">
          Você pediu para desistir
        </h2>
        <p className="text-[13px] leading-relaxed text-mid">
          Recebemos o pedido em {formatTsDateTime(order.cancelRequest.at)}. Vamos cancelar e devolver {total}; você
          recebe um e-mail quando o cancelamento for feito.
          {shipped && ' O pedido já saiu: se ele chegar, você pode recusar o recebimento.'}
        </p>
        <button
          onClick={keepOrder}
          disabled={sending}
          className="mt-2 inline-flex min-h-11 items-center text-[12.5px] font-semibold text-clay underline underline-offset-2 transition-colors hover:text-clay-d disabled:opacity-50"
        >
          {sending ? 'Enviando…' : 'Desistiu por engano? Manter o pedido'}
        </button>
        {error && (
          <p role="alert" className="mt-1 text-[12px] text-red-600">
            {error} <SessionExpiredLogin message={error} onDone={() => setError('')} className="text-red-700" />
          </p>
        )}
      </section>
    );
  }

  return (
    <section className="border border-mist rounded-2xl p-5">
      <h2 className="font-display mb-2 text-[1.15rem] leading-tight font-normal text-ink">Mudou de ideia?</h2>
      <p className="mb-3 text-[13px] leading-relaxed text-mid">
        Você pode desistir da compra, sem custo, até 7 dias depois de receber. Se ainda não chegou, é só pedir aqui.
      </p>
      <button
        onClick={cancelOrder}
        disabled={sending}
        className="border border-mist inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-[13px] font-semibold text-ink transition-[background-color,scale] duration-150 hover:bg-warm active:scale-[0.98] disabled:opacity-60"
      >
        <BusyLabel busy={sending} idle="Desistir da compra" busyText="Enviando…" spinner="dark" />
      </button>
      {error && (
        <p role="alert" className="mt-2 text-[12px] text-red-600">
          {error} <SessionExpiredLogin message={error} onDone={() => setError('')} className="text-red-700" />
        </p>
      )}
    </section>
  );
}
