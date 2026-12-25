import type { CartItem } from '@/types';

import { cartItemKey } from './cartHelpers';
import type { CartState } from './cartState';

// Totais da tela, com a quantidade mostrada antes de gravar.
export function cartTotals({ threshold, cart, couponApplied, qtyOverride, shipCents }: CartState) {
  const items: CartItem[] = (cart?.items ?? []).map(i => {
    const q = qtyOverride[cartItemKey(i)];
    return q === undefined ? i : { ...i, quantity: q };
  });
  const subtotal = items.reduce((a, i) => a + i.unitPrice * i.quantity, 0);
  // Só vale o cupom que continua gravado no carrinho: quando ele deixava de
  // valer (ou saía por outra aba), o resumo seguia mostrando o desconto.
  const coupon = couponApplied && couponApplied.code === cart?.couponCode ? couponApplied : null;
  const discount = coupon?.discount ?? 0;
  const total = Math.max(0, subtotal - discount);
  // Frete grátis conta os produtos menos o cupom (mesma regra do pagamento).
  const remaining = Math.max(0, threshold - total);
  const progress = Math.min(100, threshold > 0 ? (total / threshold) * 100 : 0);
  const freeShip = threshold > 0 && total >= threshold;
  const totalItems = items.reduce((a, i) => a + i.quantity, 0);
  // O que muda o frete: itens, quantidades e cupom (o frete grátis conta o cupom).
  // Do carrinho gravado: a cotação do servidor lê o que está salvo.
  const shipSignature = `${(cart?.items ?? []).map(i => `${i.sku}:${i.quantity}`).join(',')}|${cart?.couponCode ?? ''}`;
  const totalWithShipping = total + (shipCents ?? 0);

  return {
    items,
    subtotal,
    coupon,
    discount,
    total,
    remaining,
    progress,
    freeShip,
    totalItems,
    shipSignature,
    totalWithShipping,
  };
}

export type CartTotals = ReturnType<typeof cartTotals>;
