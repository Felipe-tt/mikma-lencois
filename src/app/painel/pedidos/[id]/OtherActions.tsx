import Link from 'next/link';

import { IconExchange } from '@/components/ui/Icon';

import type { OrderPageModel } from './orderModel';

// Outras ações: troca ou devolução, cancelar e apagar o pedido.
export function OtherActions({ f }: { f: OrderPageModel }) {
  const {
    order,
    deleting,
    cancellingOrder,
    cancelOrderError,
    setReturnModalOpen,
    returnRegistered,
    canDelete,
    handleDelete,
    handleCancelOrder,
  } = f;
  const canReturn =
    order.status !== 'pending_payment' && order.status !== 'payment_expired' && order.status !== 'cancelled';
  const canCancel = order.status !== 'cancelled' && order.status !== 'delivered';
  // Cancelado com dinheiro envolvido não tem ação nenhuma: sobrava só o título.
  if (!canReturn && !canCancel && !canDelete && !cancelOrderError) return null;
  return (
    <>
      <h2 className="mt-6 px-1 font-sans text-[15px] font-semibold text-mid">Outras ações</h2>

      {/* ── Troca / devolução ── */}
      {canReturn && (
        <div className="flex flex-col gap-2">
          {returnRegistered && (
            <p
              role="status"
              className="border animate-fade-in rounded-xl border-emerald-200 bg-emerald-50 px-3 py-2 text-[15px] text-emerald-700 sm:text-[12px]"
            >
              Registrado. Acompanhe em{' '}
              <Link href="/painel/trocas" className="font-semibold underline">
                Trocas
              </Link>
              .
            </p>
          )}
          <button
            onClick={() => setReturnModalOpen(true)}
            className="border border-mist flex min-h-12 w-full items-center justify-center gap-2 rounded-xl py-3 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[14px]"
          >
            <IconExchange size={16} /> Registrar troca ou devolução
          </button>
        </div>
      )}

      {/* ── Cancelar pedido (lojista) ── */}
      {/* Fora do bloco do botão: o aviso de "corrida da Uber não cancelada"
            aparece depois que o pedido já virou cancelado. */}
      {cancelOrderError && (
        <p
          role="alert"
          className="border rounded-xl border-red-200 bg-red-50 px-3 py-2 text-[15px] text-red-600 sm:text-[12px]"
        >
          {cancelOrderError}
        </p>
      )}
      {canCancel && (
        <div className="flex flex-col gap-2">
          <button
            onClick={handleCancelOrder}
            disabled={cancellingOrder}
            className="border min-h-12 w-full rounded-xl border-red-200 bg-red-50 py-3 text-[15px] font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50 sm:text-[14px] dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300"
          >
            {cancellingOrder ? 'Cancelando…' : 'Cancelar este pedido'}
          </button>
        </div>
      )}

      {/* ── Apagar ── */}
      {/* Vendedor: só cancelado sem dinheiro envolvido (pedido com dinheiro
            fica pros relatórios e o registro de estorno). Admin: qualquer um. */}
      {canDelete && (
        <button
          onClick={handleDelete}
          disabled={deleting}
          className="min-h-12 self-center border-0 bg-transparent px-2 text-[15px] text-red-700 underline underline-offset-2 transition-colors hover:text-red-800 disabled:opacity-50 sm:text-[13px]"
        >
          {deleting
            ? 'Apagando…'
            : order.status === 'cancelled'
              ? 'Apagar este pedido cancelado'
              : 'Apagar este pedido'}
        </button>
      )}
    </>
  );
}
