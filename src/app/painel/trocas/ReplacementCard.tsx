'use client';
import Link from 'next/link';

import { BusyLabel } from '@/components/ui/BusyLabel';
import type { Replacement } from '@/lib/hooks/useReplacementOrder';
import { formatCurrency, formatDate } from '@/lib/utils/format';
import type { ReturnRequest } from '@/types';

import type { Extras } from './ReturnCard';

function money(balance: number): string {
  if (balance > 0) return `Cliente paga ${formatCurrency(balance)} (diferença e frete)`;
  return balance < 0 ? `Loja devolve ${formatCurrency(-balance)} ao concluir` : 'Nada a pagar';
}

/** Peça nova da troca: o que é, quanto o cliente paga e se já pagou. */
export function ReplacementCard({
  r,
  replacement,
  busy,
  onCreate,
}: {
  r: ReturnRequest & Extras;
  replacement: Replacement | null;
  busy: boolean;
  onCreate: () => void;
}) {
  const balance = r.saldoCents ?? 0;
  const answered = r.status === 'aprovada' || r.status === 'concluida';
  const missing = answered && !r.reenvioOrderId;
  const expired = answered && replacement?.state === 'venceu';
  return (
    <div className="border border-mist mb-3 flex flex-col gap-1 rounded-xl px-4 py-3 text-[15px] text-mid sm:text-[12.5px]">
      <p className="text-[15px] font-bold text-ink sm:text-[14px]">Peça nova</p>
      {r.novos!.map((n, i) => (
        <p key={i} className="text-ink">
          {n.quantity}× {n.productName}, {n.variant.size}
          {n.variant.colorName ? ` · ${n.variant.colorName}` : ''}
        </p>
      ))}
      <p>
        {money(balance)}
        {r.reenvioOrderId && (
          <>
            {' '}
            ·{' '}
            <Link href={`/painel/pedidos/${r.reenvioOrderId}`} className="text-clay underline underline-offset-2">
              pedido da peça nova
            </Link>
          </>
        )}
      </p>
      {replacement?.state === 'aguardando' && balance > 0 && (
        <p className="font-semibold text-amber-700">
          Ainda não pagou{replacement.payBy ? `. Pode pagar até ${formatDate(replacement.payBy)}` : ''}.
        </p>
      )}
      {replacement?.state === 'pago' && balance > 0 && <p className="font-semibold text-emerald-700">Já pagou.</p>}
      {replacement?.state === 'cancelado' && <p className="font-semibold text-amber-700">A peça nova foi cancelada.</p>}
      {(missing || expired) && (
        <>
          <p className="font-semibold text-amber-700">
            {expired
              ? 'O prazo para pagar acabou e o pedido foi cancelado.'
              : 'O pedido da peça nova não foi criado. Confira se tem estoque.'}
          </p>
          <button
            type="button"
            onClick={onCreate}
            disabled={busy}
            aria-busy={busy || undefined}
            className="border mt-1 flex min-h-12 items-center self-start rounded-full border-ink px-5 text-[15px] font-semibold text-ink transition-[background-color,transform] duration-150 hover:bg-warm active:scale-[0.97] disabled:opacity-50 sm:text-[14px]"
          >
            <BusyLabel
              busy={busy}
              idle={expired ? 'Criar o pedido de novo' : 'Criar pedido da peça nova'}
              busyText="Criando…"
              spinner="none"
            />
          </button>
        </>
      )}
    </div>
  );
}
