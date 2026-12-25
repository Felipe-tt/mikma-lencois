import type { BuyState } from './buyState';
import type { GuestPurchase } from './guestPurchase';
import type { Purchase } from './purchase';
import type { ShippingEstimate } from './shippingEstimate';

// Tudo que as partes da caixa de compra leem: estado, compra e frete.
export type BuyBoxModel = BuyState & GuestPurchase & Purchase & ShippingEstimate;
