'use client';
import Link from 'next/link';

import { SessionExpiredLogin } from '@/components/auth/SessionExpiredLogin';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { IconAlert, IconArrowRightShort } from '@/components/ui/Icon';
import { useHiddenProducts } from '@/lib/hooks/useHiddenProducts';
import { LATE_PAYMENT_TEXT, latePaymentWaiting } from '@/lib/orders/latePayment';
import { findPendingPayments, hasValidPix } from '@/lib/orders/pendingPayment';
import type { Order } from '@/types';

// Partes da lista "Meus pedidos" (page.tsx).

export const BADGES: Record<string, string> = {
  pending_payment: 'badge-pending',
  payment_expired: 'badge-pending',
  paid: 'badge-paid',
  preparing: 'badge-preparing',
  shipped: 'badge-shipped',
  delivered: 'badge-delivered',
  cancelled: 'badge-cancelled',
};
// A situação escrita normal ("Aguardando pagamento"), sem caixa alta
// espaçada do selo padrão: lê-se como frase, não como etiqueta de sistema.
export const BADGE_TEXT = '!text-[12px] !font-medium !tracking-normal !normal-case';
export const LABELS: Record<string, string> = {
  pending_payment: 'Aguardando pagamento',
  payment_expired: 'PIX expirado',
  paid: 'Pago',
  preparing: 'Em preparo',
  shipped: 'A caminho',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
};

function pendingMessage(order: Order): string {
  if (latePaymentWaiting(order.payment)) return LATE_PAYMENT_TEXT;
  if (order.payment.method === 'card') {
    return findPendingPayments([order]).card
      ? 'Falta concluir o pagamento no cartão. Nada foi cobrado ainda.'
      : 'O banco está conferindo o pagamento no cartão. Não precisa pagar de novo.';
  }
  if (order.status === 'payment_expired') return 'O PIX deste pedido expirou. Gere um novo código para pagar.';
  if (hasValidPix(order)) {
    return 'Este pedido está aguardando pagamento. O PIX ainda vale: abra para pagar ou cancele se não quiser mais.';
  }
  return 'Este pedido está aguardando pagamento. Toque em Pagar agora para gerar o PIX, ou cancele se não quiser mais.';
}

/** Um link de avaliação por produto do pedido entregue. */
export function ReviewLinks({ order }: { order: Order }) {
  const hidden = useHiddenProducts(order.items.map(i => i.productId));
  // Um por produto (o mesmo produto em dois tamanhos é uma avaliação só).
  const items = order.items.filter(
    (it, i, all) => !hidden.has(it.productId) && all.findIndex(o => o.productId === it.productId) === i,
  );
  if (items.length === 0) return null;
  return (
    <div className="border-mist flex flex-col gap-2 border-t px-5 py-3.5 sm:px-6">
      <p className="text-[12px] text-mid">Gostou? Conte o que achou:</p>
      <div className="flex flex-wrap gap-2">
        {items.map(item => (
          <Link
            key={item.productId}
            href={`/produtos/${item.productId}#avaliar`}
            className="border inline-flex h-11 max-w-full items-center gap-1.5 rounded-full border-mist-d px-3.5 text-[12.5px] text-ink transition-colors hover:border-clay hover:text-clay"
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
              className="shrink-0 text-clay"
            >
              <path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" />
            </svg>
            <span className="truncate">Avaliar {item.productName}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

/** Pedido aguardando pagamento: pagar (ou gerar PIX novo) e cancelar. */
export function PendingActions({
  order,
  error,
  busy,
  onPay,
  onCancel,
  onClearError,
}: {
  order: Order;
  error: string | undefined;
  busy: boolean;
  onPay: () => void;
  onCancel: () => void;
  onClearError: () => void;
}) {
  const card = order.payment.method === 'card';
  const cardPage = card ? findPendingPayments([order]).card : null;
  return (
    <div className="border-t border-amber-100 bg-amber-50 px-5 py-4 sm:px-6">
      <div className="mb-3 flex items-start gap-3">
        <IconAlert size={16} className="mt-0.5 shrink-0 text-amber-500" />
        <p className="text-xs leading-relaxed text-amber-700">{pendingMessage(order)}</p>
      </div>

      {error && (
        <p role="alert" className="mb-3 animate-fade-in text-xs text-red-700">
          {error} <SessionExpiredLogin message={error} onDone={onClearError} className="text-red-800" />
        </p>
      )}

      <div className={latePaymentWaiting(order.payment) ? 'hidden' : 'flex items-center gap-3'}>
        {cardPage && (
          <a href={cardPage.checkoutUrl} className="btn-clay min-h-11 px-5 py-2.5 text-xs font-semibold tracking-wide">
            Concluir pagamento
          </a>
        )}
        {!card && (
          <button
            onClick={onPay}
            disabled={busy}
            className="btn-clay min-h-11 px-5 py-2.5 text-xs font-semibold tracking-wide"
          >
            <BusyLabel
              busy={busy}
              busyText="Gerando…"
              idle={order.status === 'payment_expired' ? 'Gerar novo PIX' : 'Pagar agora'}
            />
          </button>
        )}
        <button
          onClick={onCancel}
          disabled={busy}
          className="inline-flex min-h-11 items-center px-1 text-xs font-medium text-mid underline underline-offset-2 transition-colors hover:text-red-600 disabled:opacity-50"
        >
          Cancelar pedido
        </button>
      </div>
    </div>
  );
}

/** Lateral no desktop: ajuda pós-compra (antes o terço direito ficava vazio). */
export function OrdersHelp() {
  return (
    <aside className="sticky top-24 hidden flex-col gap-4 lg:flex">
      <div className="border border-mist rounded-3xl bg-warm/40 p-6">
        <p className="font-display text-[1.25rem] leading-tight text-ink">Precisa de ajuda?</p>
        <p className="mt-1.5 text-[13px] leading-relaxed text-mid">
          Dúvida sobre entrega, troca ou pagamento? A gente resolve.
        </p>
        <ul className="mt-5 flex flex-col gap-1">
          {[
            { href: '/trocas-e-devolucoes', label: 'Trocas e devoluções' },
            { href: '/guia-de-tamanhos', label: 'Guia de tamanhos' },
            { href: '/sobre', label: 'Falar com a loja' },
          ].map(l => (
            <li key={l.href}>
              <Link
                href={l.href}
                className="group -mx-3 flex items-center justify-between rounded-xl px-3 py-2.5 text-[13.5px] text-ink transition-colors hover:bg-paper"
              >
                {l.label}
                <IconArrowRightShort
                  size={14}
                  strokeLinejoin="miter"
                  className="text-faint transition-transform duration-200 group-hover:translate-x-0.5"
                />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
