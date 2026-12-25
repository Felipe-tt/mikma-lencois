import Link from 'next/link';

import { BusyLabel } from '@/components/ui/BusyLabel';
import { formatCurrency } from '@/lib/utils/format';

import type { CheckoutModel } from './checkoutModel';

// PIX ou cartão deixado aberto: pagar esse em vez de gerar outro.
export function OpenOrderNotices({ f }: { f: CheckoutModel }) {
  const { openPix, openCard, cardCancelling, cardCancelErr, cancelOpenCard } = f;
  return (
    <>
      {openPix && (
        <div
          role="status"
          className="border mb-6 flex animate-fade-in flex-col justify-between gap-3 rounded-2xl border-amber-200 bg-amber-50 px-5 py-4 text-amber-900 sm:flex-row sm:items-center"
        >
          <p className="text-[13.5px] leading-snug">
            Você já tem um PIX aguardando pagamento ({formatCurrency(openPix.totalCents)}). Pague esse pedido para não
            gerar outro.
          </p>
          <Link
            href={`/pedidos/${openPix.id}`}
            className="inline-flex h-11 shrink-0 items-center self-start rounded-full bg-amber-900 px-5 text-[13px] font-semibold text-amber-50 transition-colors hover:bg-amber-800 sm:self-auto"
          >
            Ver PIX do pedido
          </Link>
        </div>
      )}
      {openCard && (
        <div
          role="status"
          className="border mb-6 flex animate-fade-in flex-col justify-between gap-3 rounded-2xl border-amber-200 bg-amber-50 px-5 py-4 text-amber-900 sm:flex-row sm:items-center"
        >
          <div className="text-[13.5px] leading-snug">
            <p>
              Você tem um pagamento no cartão não concluído ({formatCurrency(openCard.totalCents)}). Conclua esse pedido
              ou cancele para não gerar outro.
            </p>
            {cardCancelErr && (
              <p role="alert" className="mt-1.5 text-[12.5px] text-red-700">
                {cardCancelErr}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-3 self-start sm:self-auto">
            <a
              href={openCard.checkoutUrl}
              className="inline-flex h-11 items-center rounded-full bg-amber-900 px-5 text-[13px] font-semibold text-amber-50 transition-colors hover:bg-amber-800"
            >
              Retomar pagamento
            </a>
            <button
              type="button"
              onClick={cancelOpenCard}
              disabled={cardCancelling}
              className="inline-flex min-h-11 items-center px-1 text-[13px] font-medium underline underline-offset-2 hover:text-red-700 disabled:opacity-50"
            >
              <BusyLabel busy={cardCancelling} idle="Cancelar pedido" busyText="Cancelando…" spinner="dark" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
