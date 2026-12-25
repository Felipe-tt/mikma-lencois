import Link from 'next/link';

import { BuildTogether } from '@/components/cart/BuildTogether';
import { EmptySuggestions } from '@/components/cart/EmptySuggestions';
import { IconProducts } from '@/components/ui/Icon';
import { startNavigation } from '@/components/ui/NavigationProgress';
import { setReturnTo } from '@/lib/auth/returnTo';

import type { CartModel } from './cartModel';
import { UndoBar } from './UndoBar';

// Carrinho vazio: produtos, entrar para ver o salvo e montar junto.
export function EmptyCart({ f }: { f: CartModel }) {
  const { user, router, cart } = f;
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center">
      <div className="border border-mist mb-6 flex h-16 w-16 items-center justify-center rounded-full">
        <IconProducts size={22} strokeWidth={1.5} strokeLinejoin="miter" className="text-faint" />
      </div>
      <h1
        id="cart-empty-title"
        tabIndex={-1}
        className="font-display mb-3 text-3xl font-normal text-ink focus:outline-none"
      >
        Carrinho vazio
      </h1>
      <p className="mb-8 max-w-[28ch] text-sm leading-relaxed text-mid">
        Explore nossos produtos e escolha os seus lençóis.
      </p>
      <Link href="/produtos" className="btn-primary px-8 py-3.5 text-sm font-semibold tracking-wide">
        Ver produtos
      </Link>
      {!user && (
        <p className="mt-6 text-[13px] text-mid">
          Já tem conta?{' '}
          <button
            type="button"
            onClick={() => {
              setReturnTo('/carrinho');
              startNavigation('/entrar');
              router.push('/entrar');
            }}
            className="font-semibold text-clay underline-offset-4 hover:text-clay-d hover:underline"
          >
            Entre para ver o carrinho salvo
          </button>
        </p>
      )}
      {user && <BuildTogether cart={cart} user={user} />}
      <EmptySuggestions />
      <UndoBar f={f} />
    </div>
  );
}
