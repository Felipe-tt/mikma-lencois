'use client';

import { CartSkeleton } from '@/components/ui/Skeleton';

import { useCartActions } from './cartActions';
import { useCartCoupon } from './cartCoupon';
import { CartHeader } from './CartHeader';
import { CartItemList } from './CartItemList';
import { useCartLoad } from './cartLoad';
import type { CartModel } from './cartModel';
import { useCartState } from './cartState';
import { CartSummary } from './CartSummary';
import { cartTotals } from './cartTotals';
import { CouponBox } from './CouponBox';
import { EmptyCart } from './EmptyCart';
import { FreeShippingBar } from './FreeShippingBar';
import { PillowcaseOffer } from './PillowcaseOffer';
import { UndoBar } from './UndoBar';

/**
 * Carrinho de quem tem conta ou comprou como convidado. Traz o SDK do banco
 * (~170 KB), por isso fica fora da página: visitante não precisa dele.
 */
export function CartOpen() {
  const state = useCartState();
  const load = useCartLoad(state);
  const coupon = useCartCoupon(state);
  const totals = cartTotals(state);
  const actions = useCartActions({ ...state, ...totals });
  const f: CartModel = { ...state, ...load, ...coupon, ...actions, ...totals };
  const { loading, cartLoading, stockReady, cartError } = state;
  const { items } = totals;

  if (loading || cartLoading || (items.length > 0 && !stockReady)) return <CartSkeleton />;

  if (cartError) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 py-12 text-center">
        <p className="font-display mb-2 text-2xl text-ink">Não conseguimos abrir seu carrinho</p>
        <p className="mb-6 max-w-[36ch] text-[14px] leading-relaxed text-mid">
          Verifique sua conexão e tente de novo. Seus itens continuam salvos.
        </p>
        {/* Abre a leitura de novo, sem recarregar: recarregar sem internet
            trocava o site pela página de erro do navegador. */}
        <button
          type="button"
          onClick={() => {
            state.setCartLoading(true);
            state.setListenTry(t => t + 1);
          }}
          className="btn-primary"
        >
          Tentar de novo
        </button>
      </div>
    );
  }

  if (items.length === 0) {
    return <EmptyCart f={f} />;
  }

  return (
    <div className="bg-paper min-h-screen">
      <CartHeader f={f} />

      <FreeShippingBar f={f} />

      <div className="container-shop py-8 pb-24">
        {/* Duas colunas a partir do tablet (antes a lista encolhia e o resumo
            ocupava a largura toda entre 768 e 1023px). */}
        <div className="grid grid-cols-1 items-start gap-10 md:grid-cols-[minmax(0,1fr)_300px] md:grid-rows-[auto_1fr] md:gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-16 imenso:grid-cols-[minmax(0,1fr)_560px]">
          {/* ── Itens ── */}
          <div>
            <CartItemList f={f} />

            <CouponBox f={f} />
          </div>

          {/* ── Resumo, sticky ── */}
          <CartSummary f={f} />

          <PillowcaseOffer f={f} />
        </div>
      </div>
      <UndoBar f={f} />
    </div>
  );
}
