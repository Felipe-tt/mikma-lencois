import { describe, expect, it } from 'vitest';

import { orderBreakdown } from './orderBreakdown';

const items = [{ unitPrice: 39990, quantity: 1 }];

describe('conta do pedido', () => {
  it('no cartão mostra a taxa, e as linhas fecham com o total', () => {
    const b = orderBreakdown({
      items,
      totalCents: 44932,
      productsCents: 39990,
      shippingCents: 2190,
      discountCents: 0,
      couponDiscountCents: 0,
      payment: { method: 'card', cardFeeCents: 2752 },
    });
    expect(b.cardFee).toBe(2752);
    expect(b.products + b.shipping + b.cardFee - b.pix - b.coupon).toBe(44932);
  });

  it('pedido no cartão sem a taxa gravada: a taxa é o que passa da conta', () => {
    const b = orderBreakdown({
      items,
      totalCents: 44932,
      productsCents: 39990,
      shippingCents: 2190,
      payment: { method: 'card' },
    });
    expect(b.cardFee).toBe(2752);
  });

  it('PIX com cupom: sem taxa, descontos separados', () => {
    const b = orderBreakdown({
      items: [{ unitPrice: 25990, quantity: 1 }],
      totalCents: 22982,
      productsCents: 25990,
      shippingCents: 2190,
      discountCents: 5198,
      pixDiscountCents: 2599,
      couponDiscountCents: 2599,
      payment: { method: 'pix' },
    });
    expect(b).toEqual({ products: 25990, shipping: 2190, pix: 2599, coupon: 2599, cardFee: 0 });
  });

  it('pedido antigo sem o frete gravado: o frete sai do total', () => {
    const b = orderBreakdown({ items, totalCents: 42180, payment: { method: 'card' } });
    expect(b.shipping).toBe(2190);
    expect(b.cardFee).toBe(0);
  });
});
