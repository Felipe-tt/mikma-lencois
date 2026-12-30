import Link from 'next/link';

import { BuildTogether } from '@/components/cart/BuildTogether';
import { EmptySuggestions } from '@/components/cart/EmptySuggestions';
import { IconProducts } from '@/components/ui/Icon';

import type { CartModel } from './cartModel';
import { LoginFromCart } from './LoginFromCart';
import { UndoBar } from './UndoBar';

// Carrinho vazio: produtos, entrar para ver o salvo e montar junto.
export function EmptyCart({ f }: { f: CartModel }) {
  const { user, cart } = f;
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 py-12 text-center sm:py-16">
      <div className="border border-mist mb-6 flex h-16 w-16 items-center justify-center rounded-full">
        <IconProducts size={22} strokeWidth={1.5} strokeLinejoin="miter" className="text-faint" />
      </div>
      <h1
        id="cart-empty-title"
        tabIndex={-1}
        className="font-display mb-3 text-3xl font-normal text-ink focus:outline-none"
      >
        Seu carrinho está vazio
      </h1>
      <p className="mb-8 max-w-[30ch] text-sm leading-relaxed text-mid">
        Escolha um lençol, uma fronha ou um jogo de cama e ele aparece aqui.
      </p>
      <Link href="/produtos" prefetch className="btn-primary px-8 py-3.5 text-sm font-semibold tracking-wide">
        Ver produtos
      </Link>
      <LoginFromCart f={f} className="mt-6">
        Entre para ver o carrinho salvo
      </LoginFromCart>
      {user && <BuildTogether cart={cart} user={user} />}
      <EmptySuggestions />
      <UndoBar f={f} />
    </div>
  );
}
