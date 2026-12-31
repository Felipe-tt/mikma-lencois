import Link from 'next/link';
import { useEffect } from 'react';

import { BuildTogether } from '@/components/cart/BuildTogether';
import { CartShipping } from '@/components/cart/CartShipping';
import { ReservedUnitsNotice } from '@/components/cart/ReservedUnitsNotice';
import { Rolling } from '@/components/ui/Rolling';
import { formatCurrency } from '@/lib/utils/format';

import type { CartModel } from './cartModel';
import { LoginFromCart } from './LoginFromCart';
import { PaymentHint } from './PaymentHint';

// Resumo fixo: valores, frete, pagamento e finalizar compra.
export function CartSummary({ f }: { f: CartModel }) {
  const {
    user,
    cart,
    pausedNotice,
    unitLimit,
    pixRule,
    cardFees,
    cardMin,
    setShipCents,
    router,
    goingToCheckout,
    setGoingToCheckout,
    hasUnavailableItem,
    subtotal,
    coupon,
    discount,
    freeShip,
    totalItems,
    shipSignature,
    totalWithShipping,
  } = f;

  // Os arquivos do checkout chegam enquanto a pessoa confere a sacola: o
  // toque abre a página inteira, que já os acha no cache do navegador.
  useEffect(() => router.prefetch('/checkout'), [router]);
  return (
    <div className="w-full md:row-span-2 lg:sticky lg:top-6">
      <div className="border border-mist overflow-hidden rounded-2xl bg-warm/30">
        <div className="border-mist border-b px-5 py-4">
          <h2 className="font-sans text-[15px] font-semibold text-ink">Resumo do pedido</h2>
        </div>

        <div className="flex flex-col gap-3 px-5 py-4">
          <div className="flex justify-between text-sm text-mid">
            <span>
              Subtotal ({totalItems} {totalItems === 1 ? 'item' : 'itens'})
            </span>
            <span className="font-medium text-ink">
              <Rolling value={subtotal}>{formatCurrency(subtotal)}</Rolling>
            </span>
          </div>

          {coupon && (
            <div className="flex justify-between text-sm text-emerald-700">
              <span>Desconto ({coupon.code})</span>
              <span className="font-semibold">−{formatCurrency(coupon.discount)}</span>
            </div>
          )}

          {user && <CartShipping uid={user.uid} signature={shipSignature} freeShip={freeShip} onPrice={setShipCents} />}
        </div>

        <div className="border-mist flex items-baseline justify-between border-t px-5 pt-4 pb-4">
          <span className="text-sm font-semibold text-ink">Total estimado</span>
          <span className="font-display text-2xl text-ink">
            <Rolling value={totalWithShipping}>{formatCurrency(totalWithShipping)}</Rolling>
          </span>
        </div>
        <PaymentHint
          total={totalWithShipping}
          subtotal={subtotal}
          discount={discount}
          pixRule={pixRule}
          cardFees={cardFees}
          cardMin={cardMin}
        />

        <div className="px-5 pb-5">
          <ReservedUnitsNotice units={totalItems} limit={unitLimit} className="mb-3" />
          {hasUnavailableItem ? (
            <div
              className="flex h-14 w-full cursor-not-allowed items-center justify-center rounded-full bg-mist text-sm font-semibold text-faint"
              title="Remova os itens indisponíveis pra continuar"
            >
              Remova os itens indisponíveis
            </div>
          ) : unitLimit > 0 && totalItems > unitLimit ? (
            <div className="flex h-14 w-full cursor-not-allowed items-center justify-center rounded-full bg-mist text-sm font-semibold text-faint">
              Diminua para até {unitLimit} peças
            </div>
          ) : pausedNotice ? (
            <div role="status" className="border border-mist rounded-2xl bg-warm/60 px-4 py-3.5 text-center">
              <p className="text-[13px] font-semibold text-ink">Compras pausadas no momento</p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-mid">{pausedNotice}</p>
            </div>
          ) : (
            // Página inteira, não navegação do React: o checkout tem a
            // própria política de segurança (CSP) para o formulário do
            // cartão, e ela só vale quando o documento abre nele.
            // O carregamento da página inteira leva um instante no celular:
            // o botão responde na hora com o indicador, e um segundo toque
            // não recomeça a navegação.
            <a
              href="/checkout"
              aria-busy={goingToCheckout || undefined}
              onClick={e => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                if (goingToCheckout) {
                  e.preventDefault();
                  return;
                }
                setGoingToCheckout(true);
              }}
              className={`flex h-14 w-full items-center justify-center rounded-full bg-ink text-sm font-semibold text-paper transition-[background-color,scale] duration-200 hover:bg-clay active:scale-[0.99] ${goingToCheckout ? 'pointer-events-none cursor-wait' : ''}`}
            >
              Finalizar compra
              {goingToCheckout ? (
                <span aria-hidden="true" className="spinner-sm ml-2.5" />
              ) : (
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  className="ml-2 opacity-60"
                >
                  <path d="M5 12h14M12 5l7 7-7 7" />
                </svg>
              )}
            </a>
          )}
        </div>
      </div>

      <div className="mt-5 text-center">
        <Link
          href="/produtos"
          className="-my-3.5 inline-block py-3.5 text-xs text-faint transition-colors hover:text-clay"
        >
          Continuar comprando
        </Link>
        {/* Convidado com itens: entrar aqui volta para o carrinho com eles. */}
        {(!user || user.isAnonymous) && <LoginFromCart className="mt-2">Entre e seus itens vão junto</LoginFromCart>}
      </div>
      {user && <BuildTogether cart={cart} user={user} />}
    </div>
  );
}
