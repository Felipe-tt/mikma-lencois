/**
 * Conta do pedido como o cliente viu no checkout: produtos, frete, descontos
 * e, no cartão, a taxa (e os juros, de 4x) que entrou por cima. Sem a taxa,
 * a página do pedido no cartão mostrava produtos e frete que não fechavam
 * com o total.
 */
export interface OrderBreakdownInput {
  items: Array<{ unitPrice: number; quantity: number }>;
  totalCents: number;
  discountCents?: number;
  productsCents?: number;
  shippingCents?: number;
  pixDiscountCents?: number;
  couponDiscountCents?: number;
  payment?: { method?: string; cardFeeCents?: number } | null;
}

export function orderBreakdown(o: OrderBreakdownInput) {
  const products = o.productsCents ?? o.items.reduce((t, i) => t + i.unitPrice * i.quantity, 0);
  const discount = o.discountCents ?? 0;
  const pix = o.pixDiscountCents ?? 0;
  const coupon = o.couponDiscountCents ?? discount - pix;
  // Pedido antigo sem o frete gravado: o frete é o que sobra do total.
  if (o.shippingCents == null) {
    return { products, shipping: Math.max(0, o.totalCents - products + discount), pix, coupon, cardFee: 0 };
  }
  const shipping = o.shippingCents;
  const cardFee =
    o.payment?.method === 'card'
      ? Math.max(0, o.payment.cardFeeCents ?? o.totalCents - (products - discount + shipping))
      : 0;
  return { products, shipping, pix, coupon, cardFee };
}
