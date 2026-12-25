import type { CheckoutLoad } from './checkoutLoad';
import type { CheckoutState } from './checkoutState';
import type { CheckoutSteps } from './checkoutSteps';
import type { CheckoutSubmit } from './checkoutSubmit';
import type { CheckoutTotals } from './checkoutTotals';
import type { OpenCard } from './openCard';
import type { PaymentState } from './paymentState';
import type { ShippingQuote } from './shippingQuote';

// Tudo que as partes do checkout leem: estado, contas e ações.
export type CheckoutModel = CheckoutState &
  PaymentState &
  ShippingQuote &
  CheckoutLoad &
  CheckoutSteps &
  OpenCard &
  CheckoutTotals &
  CheckoutSubmit;
