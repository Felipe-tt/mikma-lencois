import { IconPlus } from '@/components/ui/Icon';
import { Rolling } from '@/components/ui/Rolling';
import { formatCurrency } from '@/lib/utils/format';

import { StaffPriceInsight } from '../StaffPriceInsight';
import type { BuyBoxModel } from './buyBoxModel';

// Barra fixa de compra no celular.
export function MobileBuyBar({ f }: { f: BuyBoxModel }) {
  const {
    product,
    loading,
    adding,
    buyingNow,
    cartError,
    selectedVariant,
    outOfStock,
    canAlert,
    cardTotal,
    pixTotal,
    addToCart,
    buyNow,
    busy,
  } = f;
  return (
    <>
      {/* ── Barra fixa mobile, padrão universal de PDP de marketplace ── */}
      <div
        data-mobile-buybar
        className="bg-paper border-mist fixed inset-x-0 bottom-0 z-40 flex items-center gap-2 border-t px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(0,0,0,0.06)] min-[380px]:gap-3 sm:hidden"
      >
        {cartError && (
          <p
            role="alert"
            className="absolute inset-x-0 bottom-full border-t border-red-200 bg-red-50 px-4 py-2 text-[12px] leading-snug text-red-700"
          >
            {cartError}
          </p>
        )}
        {/* Largura do preço: a parcela quebra embaixo dele, sem invadir os botões. */}
        <div className="w-min shrink-0">
          <p className="font-display tabular-nums text-[1.2rem] leading-none whitespace-nowrap text-ink">
            <StaffPriceInsight productId={product.id}>
              <Rolling value={cardTotal}>{formatCurrency(cardTotal)}</Rolling>
            </StaffPriceInsight>
          </p>
          <p className="tabular-nums mt-1 text-[10px] leading-tight font-semibold whitespace-nowrap text-emerald-800">
            <Rolling value={pixTotal}>{formatCurrency(pixTotal)}</Rolling> no PIX
          </p>
        </div>
        {!outOfStock && (
          <button
            onClick={() => {
              if (!busy) addToCart();
            }}
            disabled={!selectedVariant || loading}
            aria-disabled={busy || undefined}
            aria-label="Adicionar ao carrinho"
            // Largura mínima do texto: trocar "Adicionar" pelo spinner não
            // encolhe o botão nem empurra o "Comprar agora".
            className="border flex h-11 min-w-[5.25rem] shrink-0 items-center justify-center gap-1.5 rounded-full border-ink px-2.5 text-[13px] font-semibold text-ink transition-[background-color,scale] duration-150 hover:bg-warm active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 aria-disabled:cursor-wait min-[360px]:min-w-[7.25rem] min-[360px]:px-3 min-[380px]:px-4"
          >
            {/* Só o ícone parecia "ir para o carrinho" ao lado do Comprar agora. */}
            {adding ? (
              <span className="spinner-dark" />
            ) : (
              <>
                {/* Tela de 320 px: sem o ícone, senão o "Comprar" saía cortado. */}
                <IconPlus size={15} strokeWidth={2.2} strokeLinejoin="miter" className="hidden min-[360px]:block" />
                Adicionar
              </>
            )}
          </button>
        )}
        {canAlert ? (
          // Esgotado: em vez de um botão morto, leva ao "avise-me" e foca o e-mail.
          <button
            onClick={() => {
              const input = document.getElementById(`alerta-${product.id}`) as HTMLInputElement | null;
              input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              input?.focus({ preventScroll: true });
            }}
            className="border h-11 flex-1 rounded-full border-ink text-[14px] font-semibold text-ink transition-[background-color,scale] duration-150 hover:bg-warm active:scale-[0.98]"
          >
            Avise-me quando chegar
          </button>
        ) : (
          <button
            onClick={() => {
              if (!busy) buyNow();
            }}
            disabled={outOfStock || !selectedVariant || loading}
            aria-disabled={busy || undefined}
            className={[
              'flex-1 h-11 whitespace-nowrap px-3 min-[380px]:px-4 rounded-full text-[14px] font-semibold transition-[background-color,scale] duration-150 aria-disabled:cursor-wait',
              outOfStock || !selectedVariant
                ? 'cursor-not-allowed bg-warm text-faint'
                : 'bg-ink text-paper active:scale-[0.98]',
            ].join(' ')}
          >
            {outOfStock ? (
              'Fora de estoque'
            ) : buyingNow ? (
              <span className="inline-flex items-center gap-2">
                <span className="spinner" />
                Preparando…
              </span>
            ) : (
              <>
                Comprar<span className="hidden min-[380px]:inline"> agora</span>
              </>
            )}
          </button>
        )}
      </div>
    </>
  );
}
