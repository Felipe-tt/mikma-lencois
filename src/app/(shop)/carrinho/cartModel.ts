import type { CartActions } from './cartActions';
import type { CartCoupon } from './cartCoupon';
import type { CartLoad } from './cartLoad';
import type { CartState } from './cartState';
import type { CartTotals } from './cartTotals';

// Tudo que as partes do carrinho leem: estado, contas e ações.
export type CartModel = CartState & CartLoad & CartCoupon & CartActions & CartTotals;
