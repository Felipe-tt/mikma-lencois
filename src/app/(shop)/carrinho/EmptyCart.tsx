import { BuildTogether } from '@/components/cart/BuildTogether';

import type { CartModel } from './cartModel';
import { EmptyCartBody } from './EmptyCartBody';
import { UndoBar } from './UndoBar';

// Carrinho vazio de quem tem conta (ou é convidado): também oferece montar junto.
export function EmptyCart({ f }: { f: CartModel }) {
  const { user, cart } = f;
  return (
    <>
      <EmptyCartBody guestLogin={!user || user.isAnonymous}>
        {user && <BuildTogether cart={cart} user={user} />}
      </EmptyCartBody>
      <UndoBar f={f} />
    </>
  );
}
