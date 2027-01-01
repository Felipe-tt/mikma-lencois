import { useEffect } from 'react';

import { BusyLabel } from '@/components/ui/BusyLabel';
import { IconClock } from '@/components/ui/Icon';
import { callApi } from '@/lib/platform/callApi';

interface Props {
  orderId: string;
  /** O servidor já conferiu e venceu o PIX: não precisa perguntar de novo. */
  closed: boolean;
  /** Já perguntou ao servidor se o PIX chegou. */
  asked: boolean;
  onAsked: (asked: boolean) => void;
  failed: boolean;
  /** Pago e depois cancelado (o valor volta para o cliente). */
  refunded: boolean;
  regenerating: boolean;
  error: string;
  onRegenerate: () => void;
}

/**
 * PIX que venceu ou pedido cancelado. Quem paga no último minuto volta do app
 * do banco com o relógio zerado: confere o pagamento antes de oferecer outro
 * código, senão a pessoa pagava duas vezes. Pago, o próprio modal muda.
 */
export function PixExpired({
  orderId,
  closed,
  asked,
  onAsked,
  failed,
  refunded,
  regenerating,
  error,
  onRegenerate,
}: Props) {
  const ask = !closed && !failed;
  useEffect(() => {
    if (!ask) return;
    let alive = true;
    const done = () => {
      if (alive) onAsked(true);
    };
    // Sem resposta em 8 s, libera o botão: não prende quem quer pagar.
    const limit = setTimeout(done, 8000);
    callApi(`/api/orders/${orderId}/check-payment`, { method: 'POST' }).then(done, done);
    return () => {
      alive = false;
      clearTimeout(limit);
    };
  }, [ask, onAsked, orderId]);
  const checking = ask && !asked;

  return (
    <div className="flex w-full animate-fade-in flex-col items-center gap-4 py-4 text-center">
      <div className="border border-mist flex h-16 w-16 items-center justify-center rounded-full bg-warm">
        <IconClock size={26} className="text-clay" />
      </div>
      <div>
        <h3 className="mb-1 text-base font-semibold text-ink">
          {failed ? 'Pedido cancelado' : checking ? 'Conferindo o pagamento…' : 'Código PIX expirado'}
        </h3>
        <p className="max-w-[32ch] text-sm leading-relaxed text-faint">
          {refunded
            ? 'O pedido foi cancelado e o valor pago volta para você pelo mesmo meio de pagamento. Os detalhes estão no e-mail.'
            : failed
              ? 'O pagamento não foi identificado e o pedido foi cancelado.'
              : checking
                ? 'O tempo do código acabou. Estamos vendo se o seu PIX chegou.'
                : 'Seu pagamento ainda não apareceu. Se você já pagou, espere alguns minutos antes de gerar outro código.'}
        </p>
      </div>
      {!failed && !checking && (
        <button
          type="button"
          onClick={onRegenerate}
          disabled={regenerating}
          className="btn-clay px-6 py-3 text-xs font-semibold tracking-wide"
        >
          <BusyLabel busy={regenerating} idle="Gerar novo PIX" busyText="Gerando…" />
        </button>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
