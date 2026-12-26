import { couponExpired, couponExpiryDate } from '@/lib/payments/orderPricing';

import type { Coupon } from './CouponParts';
import { couponOffer, longDate, perCustomerText } from './couponText';

/** Cartão de um cupom: situação, o que o cliente ganha, pausar, mudar e apagar. */
export function CouponCard({
  c,
  onToggle,
  onEdit,
  onRemove,
}: {
  c: Coupon;
  onToggle: () => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const used = c.usedCount ?? 0;
  const soldOut = !!c.maxUses && used >= c.maxUses;
  const end = c.expiresAt ? couponExpiryDate(c.expiresAt) : null;
  const expired = !!c.expiresAt && couponExpired(c.expiresAt);
  // Ligado, mas o cliente já não consegue usar: a situação diz isso em vez
  // de "Valendo na loja" (antes o aviso ficava perdido no rodapé).
  const status = !c.active
    ? { text: 'Pausado, não vale na loja', tone: 'text-mid', dot: 'bg-faint' }
    : expired
      ? { text: 'Venceu, não vale mais', tone: 'text-red-700 dark:text-red-400', dot: 'bg-red-600' }
      : soldOut
        ? { text: 'Esgotado, não vale mais', tone: 'text-red-700 dark:text-red-400', dot: 'bg-red-600' }
        : { text: 'Valendo na loja', tone: 'text-emerald-700 dark:text-emerald-400', dot: 'bg-emerald-600' };
  const usesText = c.maxUses
    ? `Usado ${used} de ${c.maxUses} ${c.maxUses === 1 ? 'vez' : 'vezes'}`
    : `Usado ${used} ${used === 1 ? 'vez' : 'vezes'}, sem limite`;
  const endText = c.expiresAt
    ? end
      ? `${expired ? 'Venceu em' : 'Vale até'} ${longDate(end)}`
      : 'Data de validade ilegível'
    : 'Sem data para acabar';

  return (
    // Pausado esmaece só o código e o desconto: a situação e o botão
    // de reativar continuam nítidos.
    <div className="border border-mist bg-paper rounded-2xl px-5 py-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span
            className={`font-mono text-lg font-bold tracking-wider break-all text-ink transition-opacity ${!c.active ? 'opacity-50' : ''}`}
          >
            {c.code}
          </span>
          {/* A situação fica escrita; o botão diz o que o toque faz
              (antes era uma pílula "Ativo" que pausava sem avisar). */}
          <p className={`mt-1 flex items-center gap-1.5 text-[15px] font-semibold sm:text-[13px] ${status.tone}`}>
            <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${status.dot}`} />
            {status.text}
          </p>
        </div>
        <button
          onClick={onToggle}
          aria-label={`${c.active ? 'Pausar' : 'Reativar'} o cupom ${c.code}`}
          className={`border inline-flex h-12 shrink-0 items-center px-4 text-[15px] font-semibold transition-colors sm:text-[13px] ${c.active ? 'border-mist text-ink hover:bg-warm' : 'border-ink bg-ink text-paper hover:bg-ink/80'} rounded-full`}
        >
          {c.active ? 'Pausar' : 'Reativar'}
        </button>
      </div>
      {/* O que o cliente ganha numa frase e as regras em frases curtas (antes
          uma linha só, separada por pontinhos). */}
      <div className={`flex flex-col gap-1 transition-opacity ${!c.active ? 'opacity-60' : ''}`}>
        <p className="text-[15px] leading-snug text-ink sm:text-[13px]">
          O cliente ganha {couponOffer(c.type, c.value, c.minOrderCents)}.
        </p>
        <p className="text-[15px] leading-snug text-mid sm:text-[13px]">
          {usesText}. {perCustomerText(c.maxUsesPerCustomer, c.firstPurchaseOnly).replace(/^./, m => m.toUpperCase())}.{' '}
          <span className={expired ? 'font-semibold text-red-700 dark:text-red-400' : ''}>{endText}.</span>
        </p>
      </div>
      <div className="border-mist mt-3 flex items-center justify-between gap-3 border-t pt-2">
        <button
          onClick={onEdit}
          aria-label={`Mudar o cupom ${c.code}`}
          className="-ml-2 inline-flex min-h-12 items-center rounded-lg px-2 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[13px]"
        >
          Mudar
        </button>
        <button
          onClick={onRemove}
          aria-label={`Apagar o cupom ${c.code}`}
          className="-mr-2 inline-flex min-h-12 shrink-0 items-center rounded-lg px-2 text-[15px] font-semibold text-red-700 transition-colors hover:text-red-800 sm:text-[13px] dark:text-red-400"
        >
          Apagar
        </button>
      </div>
    </div>
  );
}
