'use client';

import { PIXModal } from '@/components/checkout/PIXModal';
import { CheckoutSkeleton } from '@/components/ui/Skeleton';

import { AddressStep } from './AddressStep';
import { useCheckoutLoad } from './checkoutLoad';
import type { CheckoutModel } from './checkoutModel';
import { Section } from './CheckoutSection';
import { useCheckoutState } from './checkoutState';
import { useCheckoutSteps } from './checkoutSteps';
import { useCheckoutSubmit } from './checkoutSubmit';
import { CheckoutTopBar } from './CheckoutTopBar';
import { useCheckoutTotals } from './checkoutTotals';
import { useCouponCheck } from './couponCheck';
import { FormAlerts } from './FormAlerts';
import { IdentificationStep } from './IdentificationStep';
import { MobileSummary } from './MobileSummary';
import { MobileTotals } from './MobileTotals';
import { useOpenCard } from './openCard';
import { OpenOrderNotices } from './OpenOrderNotices';
import { OrderSummary } from './OrderSummary';
import { PayButton } from './PayButton';
import { PaymentOptions } from './PaymentOptions';
import { usePaymentState } from './paymentState';
import { ShippingOptions } from './ShippingOptions';
import { useShippingQuote } from './shippingQuote';

// ── Main component ────────────────────────────────────────────────────────────
export default function CheckoutPage() {
  const state = useCheckoutState();
  const pay = usePaymentState(state);
  const quote = useShippingQuote({ ...state, ...pay });
  const load = useCheckoutLoad({ ...state, ...pay, ...quote });
  const steps = useCheckoutSteps({ ...state, ...pay, ...quote, ...load });
  const open = useOpenCard({ ...state, ...pay, ...quote, ...load, ...steps });
  const totals = useCheckoutTotals({ ...state, ...pay, ...quote, ...load, ...steps, ...open });
  const sub = useCheckoutSubmit({ ...state, ...pay, ...quote, ...load, ...steps, ...open, ...totals });
  useCouponCheck({ ...state, ...pay, ...quote, ...load, ...steps, ...open, ...totals, ...sub });
  const f: CheckoutModel = { ...state, ...pay, ...quote, ...load, ...steps, ...open, ...totals, ...sub };
  const { loading, cartLoading, pixData, total, router, submit, onFieldEnter, formTouchedRef, step } = f;

  if (loading || cartLoading) return <CheckoutSkeleton />;
  if (pixData) {
    return (
      <PIXModal
        qrCode={pixData.qrCode}
        copyPaste={pixData.copyPaste}
        orderId={pixData.orderId}
        totalCents={pixData.totalCents ?? total}
        expiresAt={pixData.expiresAt}
        // replace: voltar da página do pedido não reabre o checkout vazio.
        onClose={() => router.replace(`/pedidos/${pixData.orderId}`)}
      />
    );
  }

  return (
    <div className="bg-paper min-h-screen">
      <CheckoutTopBar f={f} />

      <div className="container-shop py-6 sm:py-10">
        <h1 className="font-display mb-5 text-[1.9rem] leading-tight font-normal text-ink sm:mb-7 sm:text-[2.4rem]">
          Finalizar compra
        </h1>
        <OpenOrderNotices f={f} />
        <div className="flex flex-col items-start gap-6 lg:grid lg:grid-cols-[1fr_400px] lg:gap-12 imenso:grid-cols-[1fr_560px]">
          {/* ── Formulário accordion ── */}
          <form
            onSubmit={submit}
            onKeyDown={onFieldEnter}
            onInput={() => {
              formTouchedRef.current = true;
            }}
            className="flex w-full flex-col gap-3"
          >
            <MobileSummary f={f} />

            <FormAlerts f={f} />

            <IdentificationStep f={f} />

            <AddressStep f={f} />

            {/* ── Seção 3: Entrega + Pagamento ── */}
            <Section num={3} label="Entrega e pagamento" open={step === 3} done={false}>
              <div className="flex flex-col gap-6">
                <ShippingOptions f={f} />

                <PaymentOptions f={f} />

                <MobileTotals f={f} />

                <PayButton f={f} />
              </div>
            </Section>
          </form>

          {/* ── Order summary sticky ── */}
          <div className="hidden w-full lg:sticky lg:top-[72px] lg:block">
            <OrderSummary f={f} />
          </div>
        </div>
      </div>
    </div>
  );
}
