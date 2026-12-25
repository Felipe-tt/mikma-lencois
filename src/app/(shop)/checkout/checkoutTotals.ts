import {
  computePixTotalCents,
  computePixDiscountCents,
  computeCardTotalCents,
  cardInstallmentTotalCents,
  noInterestInstallments,
  maxInstallments,
  effectiveMonthlyRate,
  annualRate,
} from '@/lib/payments/orderPricing';

import type { CheckoutState } from './checkoutState';
import type { PaymentState } from './paymentState';

// Totais do PIX e do cartão, parcelas e juros, com as mesmas contas do servidor.
export function useCheckoutTotals({
  cart,
  couponApplied,
  payMethod,
  setPayMethod,
  installments,
  setInstall,
  savedCards,
  cardChoice,
  selectedShipping,
  pixThresholdCents,
  cardMin,
  pixDiscountPct,
  pixRuleLoaded,
  cardFees,
}: CheckoutState & PaymentState) {
  const items = cart?.items ?? [];
  const subtotal = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  const shipCents = selectedShipping?.priceCents ?? 0;
  // Mesmas funções que o servidor usa pra cobrar (lib/payments/orderPricing): antes
  // esta tela ignorava o cupom do carrinho e os juros do parcelamento, e o
  // valor cobrado saía diferente do mostrado.
  const couponDiscount =
    couponApplied && couponApplied.code === (cart?.couponCode ?? null) ? couponApplied.discount : 0;
  const pixDiscount = computePixDiscountCents(
    subtotal,
    { pixDiscountThresholdCents: pixThresholdCents, pixDiscountPct },
    couponDiscount,
  );
  const pixTotal = computePixTotalCents({
    productsCents: subtotal,
    pixDiscountCents: pixDiscount,
    couponDiscountCents: couponDiscount,
    shippingCents: shipCents,
  });
  const cardArgs = { productsCents: subtotal, couponDiscountCents: couponDiscount, shippingCents: shipCents };
  // Total cobrado em n parcelas (mesma conta do servidor) e o pedido sem taxa.
  const cardTotalFor = (n: number) => cardInstallmentTotalCents(cardArgs, n, cardFees);
  const creditBase = computeCardTotalCents(cardArgs);
  // Cartão salvo escolhido (o mínimo da AbacatePay é R$ 1,00).
  const savedChosen = savedCards.find(c => c.id === cardChoice) ?? null;
  const creditTotal = cardTotalFor(installments);
  const total = payMethod === 'pix' ? pixTotal : creditTotal;
  const totalItems = items.reduce((s, i) => s + i.quantity, 0);
  // Cartão e parcelamento: mesma regra do servidor (lib/payments/orderPricing).
  const cardAllowed = creditBase >= cardMin;
  const maxInstall = maxInstallments(creditBase);
  // Carrinho, cupom ou frete mudou e a escolha deixou de valer: volta para o
  // que o servidor aceita (antes ia e voltava com erro na hora de pagar).
  if (payMethod === 'credit' && !cardAllowed && subtotal > 0) setPayMethod('pix');
  if (installments > maxInstall) setInstall(maxInstall);
  const installVal = Math.round(creditTotal / installments);
  // Quanto o PIX sai mais barato que o cartão à vista (desconto do PIX e a
  // taxa da operadora, que só o cartão tem). É o que incentiva o PIX.
  const pixSaves = cardAllowed ? Math.max(0, cardTotalFor(1) - pixTotal) : 0;
  // Falta pouco para ganhar o desconto do PIX (regra: produtos acima do mínimo).
  const pixMissing =
    pixRuleLoaded && pixDiscount === 0 && pixThresholdCents > 0 && pixDiscountPct > 0 && subtotal > 0
      ? pixThresholdCents - subtotal
      : 0;
  // Até 3x o total é o mesmo (sem juros); de 4x, a diferença é juros.
  const noFeeInstall = noInterestInstallments(cardArgs);
  const noInterestTotal = cardTotalFor(noFeeInstall);
  const interestFor = (n: number) => cardTotalFor(n) - noInterestTotal;
  // Resumo: taxa do cartão (igual de 1x a 3x) e, de 4x, os juros.
  const creditFees = interestFor(installments);
  const cardFeeCents = noInterestTotal - creditBase;
  // Taxa efetiva ao mês e ao ano dos juros do parcelamento (CDC art. 52, II).
  const pct = (v: number) => (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rateLabel = (n: number) => {
    const monthly = effectiveMonthlyRate(noInterestTotal, cardTotalFor(n) / n, n);
    return `${pct(monthly)}% ao mês, ${pct(annualRate(monthly))}% ao ano`;
  };

  // Cupom aplicado no carrinho: revalida com o mesmo endpoint do carrinho
  // (e a mesma regra das rotas de pagamento) pra mostrar o desconto real.
  const cartCoupon = cart?.couponCode ?? null;
  return {
    items,
    subtotal,
    shipCents,
    couponDiscount,
    pixDiscount,
    pixTotal,
    cardArgs,
    cardTotalFor,
    creditBase,
    savedChosen,
    creditTotal,
    total,
    totalItems,
    cardAllowed,
    maxInstall,
    installVal,
    pixSaves,
    pixMissing,
    noFeeInstall,
    semJurosTotal: noInterestTotal,
    jurosFor: interestFor,
    creditFees,
    cardFeeCents,
    pct,
    rateLabel,
    cartCoupon,
  };
}

export type CheckoutTotals = ReturnType<typeof useCheckoutTotals>;
