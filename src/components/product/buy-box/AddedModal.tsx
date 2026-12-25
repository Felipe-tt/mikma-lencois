import Image from 'next/image';
import { createPortal } from 'react-dom';

import { startNavigation } from '@/components/ui/NavigationProgress';
import { formatCurrency } from '@/lib/utils/format';

import type { BuyBoxModel } from './buyBoxModel';

// Modal de item adicionado.
export function AddedModal({ f }: { f: BuyBoxModel }) {
  const {
    product,
    note,
    router,
    addedQty,
    addedPanelRef,
    selectedVariant,
    addedLabel,
    closeAdded,
    added,
    shownCartCount,
    pixDiscountThresholdCents,
    pixDiscountPct,
  } = f;
  // O preço do carrinho é o do PIX; a página mostrou o do cartão em destaque.
  // Sem dizer qual é, o valor parecia ter mudado ao adicionar. Com o desconto
  // extra do PIX alcançado o valor final é outro: aí fica sem rótulo.
  const pixExtra = pixDiscountPct > 0 && pixDiscountThresholdCents > 0;
  const isPixPrice = !pixExtra || product.price * addedQty < pixDiscountThresholdCents;
  return (
    <>
      {/* ── Modal: item adicionado ── */}
      {added.mounted &&
        createPortal(
          <div
            className="overlay-backdrop fixed inset-0 z-[80] flex items-end justify-center sm:items-center"
            data-state={added.state}
            onClick={closeAdded}
          >
            <div
              ref={addedPanelRef}
              tabIndex={-1}
              role="dialog"
              aria-modal="true"
              aria-labelledby="added-title"
              data-variant="responsive"
              className="bg-paper overlay-panel w-full overflow-hidden rounded-t-3xl pb-[env(safe-area-inset-bottom)] shadow-modal sm:mx-4 sm:max-w-sm sm:rounded-3xl sm:pb-0"
              onClick={e => e.stopPropagation()}
            >
              {/* Alça do bottom sheet no celular */}
              <span aria-hidden="true" className="mx-auto mt-2.5 block h-1 w-10 rounded-full bg-mist-d sm:hidden" />
              <div className="px-6 pt-5 pb-5 sm:pt-6">
                <div className="mb-4 flex items-center gap-2.5">
                  <span className="animate-heart-pop flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      {/* O check se desenha. */}
                      <polyline className="check-draw" points="20 6 9 17 4 12" />
                    </svg>
                  </span>
                  <h3 id="added-title" className="font-display text-[1.25rem] leading-none font-normal text-ink">
                    Adicionado ao carrinho
                  </h3>
                </div>
                {/* O que entrou: foto, variação e valor */}
                <div className="flex items-center gap-3.5 rounded-2xl bg-warm/60 p-3">
                  <span className="relative h-[70px] w-14 shrink-0 overflow-hidden rounded-xl bg-warm">
                    {product.images[0] && (
                      <Image src={product.images[0]} alt="" fill sizes="56px" className="object-cover" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-[13.5px] leading-snug font-medium text-ink">{product.name}</p>
                    {/* Mesmo rótulo da página: sem "Único" na fronha avulsa e com
                      a cor escrita como no botão; a fronha trocada aparece. */}
                    {selectedVariant && <p className="mt-0.5 truncate text-[12px] text-mid">{addedLabel}</p>}
                    {note && <p className="mt-0.5 truncate text-[12px] text-mid">{note}</p>}
                    <p className="tabular-nums mt-1 text-[12.5px] text-ink">
                      {addedQty} × {formatCurrency(product.price)}
                      {isPixPrice && <span className="text-mid"> no PIX</span>}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2 px-6 pb-6">
                <button
                  type="button"
                  autoFocus
                  onClick={() => {
                    startNavigation('/carrinho');
                    router.push('/carrinho');
                  }}
                  className="border h-12 w-full rounded-full border-ink bg-ink text-[14px] font-semibold text-paper transition-[background-color,border-color,transform] duration-150 hover:border-clay hover:bg-clay active:scale-[0.98]"
                >
                  Ver carrinho
                  {shownCartCount > 0 ? ` (${shownCartCount} ${shownCartCount === 1 ? 'item' : 'itens'})` : ''}
                </button>
                <button
                  type="button"
                  onClick={closeAdded}
                  className="border border-mist h-12 w-full rounded-full text-[14px] font-semibold text-mid transition-[border-color,color,transform] duration-150 hover:border-ink/50 hover:text-ink active:scale-[0.98]"
                >
                  Continuar comprando
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
