import * as fc from 'fast-check';
import { describe, it, expect } from 'vitest';

import { cardFeeFor } from './gatewayFees';
import {
  computeProductsCents,
  cardInstallmentTotalCents,
  noInterestInstallments,
  NO_INTEREST_INSTALLMENTS,
  cardMinCents,
  maxInstallments,
  validateCoupon,
  couponExpired,
  couponExpiryDate,
  computePixDiscountCents,
  computePixTotalCents,
  computeCardTotalCents,
  type CouponLike,
  effectiveMonthlyRate,
  annualRate,
  interestFreeHint,
} from './orderPricing';

describe('computeProductsCents', () => {
  it('soma preço × quantidade de todos os itens', () => {
    expect(
      computeProductsCents([
        { unitPrice: 5000, quantity: 2 },
        { unitPrice: 3000, quantity: 1 },
      ]),
    ).toBe(13000);
  });

  it('retorna 0 pra carrinho vazio', () => {
    expect(computeProductsCents([])).toBe(0);
  });
});

describe('validateCoupon', () => {
  const base: CouponLike = { active: true, type: 'percent', value: 10 };

  it('calcula desconto percentual corretamente', () => {
    const r = validateCoupon(base, 10000);
    expect(r).toEqual({ valid: true, discountCents: 1000 });
  });

  it('calcula desconto fixo corretamente (ignora o subtotal)', () => {
    const r = validateCoupon({ ...base, type: 'fixed', value: 1500 }, 10000);
    expect(r).toEqual({ valid: true, discountCents: 1500 });
  });

  it('arredonda o desconto percentual pro centavo mais próximo', () => {
    // 10% de 9999 = 999.9 -> arredonda pra 1000
    const r = validateCoupon(base, 9999);
    expect(r.discountCents).toBe(1000);
  });

  it('rejeita cupom inativo', () => {
    const r = validateCoupon({ ...base, active: false }, 10000);
    expect(r.valid).toBe(false);
    expect(r.discountCents).toBe(0);
    expect(r.reason).toMatch(/inativo/i);
  });

  it('rejeita cupom expirado', () => {
    const r = validateCoupon({ ...base, expiresAt: '2020-01-01T00:00:00Z' }, 10000, new Date('2026-01-01'));
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/expirado/i);
  });

  it('aceita cupom no limite exato de expiração como já expirado (>= agora)', () => {
    const now = new Date('2026-01-01T12:00:00Z');
    const r = validateCoupon({ ...base, expiresAt: now.toISOString() }, 10000, now);
    expect(r.valid).toBe(false);
  });

  it('aceita cupom que ainda não expirou', () => {
    const r = validateCoupon({ ...base, expiresAt: '2099-01-01T00:00:00Z' }, 10000, new Date('2026-01-01'));
    expect(r.valid).toBe(true);
  });

  it('rejeita cupom esgotado (usedCount >= maxUses)', () => {
    const r = validateCoupon({ ...base, maxUses: 5, usedCount: 5 }, 10000);
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/esgotado/i);
  });

  it('aceita cupom ainda dentro do limite de usos', () => {
    const r = validateCoupon({ ...base, maxUses: 5, usedCount: 4 }, 10000);
    expect(r.valid).toBe(true);
  });

  it('rejeita quando o pedido não bate o mínimo exigido', () => {
    const r = validateCoupon({ ...base, minOrderCents: 20000 }, 10000);
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/mínimo/i);
    expect(r.reason).toContain('200,00');
  });

  it('aceita quando o pedido bate exatamente o mínimo exigido', () => {
    const r = validateCoupon({ ...base, minOrderCents: 10000 }, 10000);
    expect(r.valid).toBe(true);
  });

  it('não deixa usedCount ausente quebrar a checagem de maxUses', () => {
    const r = validateCoupon({ ...base, maxUses: 1 }, 10000); // usedCount undefined
    expect(r.valid).toBe(true);
  });

  it('valor vazio, negativo ou tipo estranho no cadastro: cupom não vale (nada de NaN)', () => {
    for (const bad of [
      { ...base, value: NaN },
      { ...base, value: undefined as unknown as number },
      { ...base, value: -10 },
      { ...base, value: 0 },
      { ...base, value: Infinity },
      { ...base, type: 'frete' as 'percent' },
    ]) {
      const r = validateCoupon(bad, 10000);
      expect(r).toEqual({ valid: false, reason: 'Cupom indisponível', discountCents: 0 });
    }
  });

  it('desconto fixo quebrado vira centavo inteiro', () => {
    expect(validateCoupon({ ...base, type: 'fixed', value: 1999.6 }, 10000).discountCents).toBe(2000);
  });

  it('validade só com a data vale até o fim do dia em Brasília', () => {
    const c = { ...base, expiresAt: '2026-12-24' };
    expect(validateCoupon(c, 10000, new Date('2026-12-24T23:30:00-03:00')).valid).toBe(true);
    expect(validateCoupon(c, 10000, new Date('2026-12-25T00:00:00-03:00')).valid).toBe(false);
  });

  it('validade como Date ou Timestamp do Firestore vale como a data', () => {
    const now = new Date('2026-12-20T12:00:00Z');
    const end = new Date('2026-12-24T23:59:59Z');
    const secs = Math.floor(end.getTime() / 1000);
    for (const expiresAt of [end, { toDate: () => end }, { seconds: secs, nanoseconds: 0 }]) {
      expect(validateCoupon({ ...base, expiresAt }, 10000, now).valid).toBe(true);
      expect(validateCoupon({ ...base, expiresAt }, 10000, new Date('2026-12-25T00:00:00Z')).reason).toMatch(
        /expirado/i,
      );
    }
    expect(couponExpiryDate({ seconds: secs })?.getTime()).toBe(secs * 1000);
  });

  it('Date inválida ou objeto sem data contam como vencidos', () => {
    for (const expiresAt of [new Date('x'), { toDate: () => 'x' }, { foo: 1 }] as never[]) {
      expect(couponExpired(expiresAt)).toBe(true);
    }
  });

  it('validade ilegível conta como vencida', () => {
    expect(validateCoupon({ ...base, expiresAt: 'amanhã' }, 10000).reason).toMatch(/expirado/i);
  });
});

describe('computePixDiscountCents', () => {
  const settings = { pixDiscountThresholdCents: 20000, pixDiscountPct: 5 };

  it('não dá desconto abaixo do piso', () => {
    expect(computePixDiscountCents(19999, settings)).toBe(0);
  });

  it('dá desconto a partir do piso (inclusive)', () => {
    expect(computePixDiscountCents(20000, settings)).toBe(1000); // 5% de 200
  });

  it('dá desconto acima do piso', () => {
    expect(computePixDiscountCents(30000, settings)).toBe(1500);
  });

  it('desconto desligado (threshold <= 0) nunca desconta, mesmo em pedido caro', () => {
    expect(computePixDiscountCents(1_000_000, { pixDiscountThresholdCents: 0, pixDiscountPct: 5 })).toBe(0);
  });
});

describe('computePixTotalCents', () => {
  it('soma frete e subtrai os descontos', () => {
    const total = computePixTotalCents({
      productsCents: 10000,
      pixDiscountCents: 500,
      couponDiscountCents: 1000,
      shippingCents: 2000,
    });
    expect(total).toBe(10500); // 10000 - 500 - 1000 + 2000
  });

  it('nunca fica negativo, mesmo com desconto maior que o subtotal', () => {
    const total = computePixTotalCents({
      productsCents: 1000,
      pixDiscountCents: 500,
      couponDiscountCents: 2000,
      shippingCents: 0,
    });
    expect(total).toBe(0);
  });

  it('funciona sem nenhum desconto (só produtos + frete)', () => {
    const total = computePixTotalCents({
      productsCents: 10000,
      pixDiscountCents: 0,
      couponDiscountCents: 0,
      shippingCents: 1500,
    });
    expect(total).toBe(11500);
  });
});

describe('computeCardTotalCents', () => {
  it('sem taxa: produtos - cupom + frete', () => {
    expect(computeCardTotalCents({ productsCents: 10000, couponDiscountCents: 1000, shippingCents: 500 })).toBe(9500);
  });

  it('nunca fica negativo', () => {
    expect(
      computeCardTotalCents({
        productsCents: 1000,
        couponDiscountCents: 5000,
        shippingCents: 0,
        cardFee: { fixedCents: 60, rate: 0.05 },
      }),
    ).toBe(0);
  });
});

describe('cardInstallmentTotalCents', () => {
  const args = { productsCents: 49490, couponDiscountCents: 0, shippingCents: 0 };
  const net = (total: number, n: number) => {
    const rate = ({ 1: 0.035, 2: 0.05, 3: 0.0599, 4: 0.0699, 8: 0.1147 } as Record<number, number>)[n];
    return total - total * rate - 60;
  };

  it('1x, 2x e 3x custam o mesmo (sem juros de verdade)', () => {
    expect(noInterestInstallments(args)).toBe(3);
    const t1 = cardInstallmentTotalCents(args, 1);
    expect(cardInstallmentTotalCents(args, 2)).toBe(t1);
    expect(cardInstallmentTotalCents(args, 3)).toBe(t1);
    expect(t1).toBe(Math.ceil((49490 + 60) / (1 - 0.0599)));
  });

  it('a loja nunca recebe menos que o pedido, em nenhuma parcela', () => {
    for (const n of [1, 2, 3, 4, 8]) {
      expect(net(cardInstallmentTotalCents(args, n), n)).toBeGreaterThanOrEqual(49490);
    }
  });

  it('de 4x em diante só a taxa da parcela, sem juros da loja', () => {
    expect(cardInstallmentTotalCents(args, 4)).toBe(Math.ceil((49490 + 60) / (1 - 0.0699)));
    expect(cardInstallmentTotalCents(args, 4)).toBeGreaterThan(cardInstallmentTotalCents(args, 3));
  });

  it('pedido que só vai a 2x: preço do cartão é o de 2x', () => {
    const small = { productsCents: 25000, couponDiscountCents: 0, shippingCents: 0 };
    expect(noInterestInstallments(small)).toBe(2);
    expect(cardInstallmentTotalCents(small, 1)).toBe(cardInstallmentTotalCents(small, 2));
  });

  it('taxa fora de ordem no painel não faz a loja receber menos', () => {
    const fees = { abacateFeeCardPct1x: 9, abacateFeeCardPct2x: 2, abacateFeeCardPct3x: 3, abacateFeeCardPct4x: 1 };
    const t = cardInstallmentTotalCents(args, 4, fees);
    expect(t).toBe(cardInstallmentTotalCents(args, 1, fees));
    expect(t - t * 0.09 - 60).toBeGreaterThanOrEqual(49490);
  });

  it('3000 pedidos aleatórios: a loja nunca recebe menos, com taxa arredondada para cima', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 10000, max: 5_000_000 }),
        fc.integer({ min: 1, max: 8 }),
        fc.array(fc.double({ min: 0, max: 30, noNaN: true }), { minLength: 12, maxLength: 12 }),
        fc.integer({ min: 0, max: 1000 }),
        (base, n, pcts, fixed) => {
          const fees = {
            abacateFeeCardFixedCents: fixed,
            ...Object.fromEntries(pcts.map((p, i) => [`abacateFeeCardPct${i + 1}x`, p])),
          };
          const a = { productsCents: base, couponDiscountCents: 0, shippingCents: 0 };
          const k = Math.min(n, maxInstallments(base));
          const total = cardInstallmentTotalCents(a, k, fees);
          const { rate, fixedCents } = cardFeeFor(fees, k);
          expect(total - Math.ceil(total * rate - 1e-9) - fixedCents).toBeGreaterThanOrEqual(base);
          if (k > 1 && k <= NO_INTEREST_INSTALLMENTS) expect(total).toBe(cardInstallmentTotalCents(a, 1, fees));
        },
      ),
      { numRuns: 3000 },
    );
  });

  it('loja absorve a taxa: cartão sai pelo valor do pedido', () => {
    expect(cardInstallmentTotalCents(args, 8, { abacateFeeCardToCustomer: false })).toBe(49490);
  });
});

describe('PIX + cupom nunca abatem o frete', () => {
  const settings = { pixDiscountThresholdCents: 10000, pixDiscountPct: 10 };
  it('limita o desconto PIX ao que sobra dos produtos depois do cupom', () => {
    // produtos 200, cupom 190: sobram 10; PIX de 10% (20) vira 10
    expect(computePixDiscountCents(20000, settings, 19000)).toBe(1000);
    expect(computePixDiscountCents(20000, settings, 20000)).toBe(0);
  });
  it('total nunca fica abaixo do frete', () => {
    const total = computePixTotalCents({
      productsCents: 10000,
      pixDiscountCents: 1000,
      couponDiscountCents: 10000,
      shippingCents: 1500,
    });
    expect(total).toBe(1500);
  });
});

describe('cartão: mínimo e parcelas', () => {
  it('mínimo do painel com piso de R$ 100', () => {
    expect(cardMinCents(0)).toBe(10000);
    expect(cardMinCents(5000)).toBe(10000);
    expect(cardMinCents(25000)).toBe(25000);
    expect(cardMinCents(undefined)).toBe(10000);
  });
  it('até 8x com parcela mínima de R$ 100', () => {
    expect(maxInstallments(9999)).toBe(1);
    expect(maxInstallments(10000)).toBe(1);
    expect(maxInstallments(35000)).toBe(3);
    expect(maxInstallments(500000)).toBe(8);
  });
});

describe('validateCoupon: regras por cliente', () => {
  const base: CouponLike = { active: true, type: 'percent', value: 10, usedCount: 0, maxUses: 100 };
  const now = new Date('2026-01-01T12:00:00Z');

  it('bloqueia quem já usou o limite por cliente', () => {
    const r = validateCoupon({ ...base, maxUsesPerCustomer: 1 }, 10000, now, { uses: 1, hasPaidOrder: true });
    expect(r).toMatchObject({ valid: false, reason: 'Você já usou este cupom' });
  });

  it('deixa usar enquanto não bateu o limite por cliente', () => {
    const r = validateCoupon({ ...base, maxUsesPerCustomer: 2 }, 10000, now, { uses: 1, hasPaidOrder: true });
    expect(r).toEqual({ valid: true, discountCents: 1000 });
  });

  it('sem limite por cliente, usos anteriores não importam', () => {
    expect(validateCoupon(base, 10000, now, { uses: 9, hasPaidOrder: true }).valid).toBe(true);
  });

  it('primeira compra: bloqueia quem já tem pedido pago', () => {
    const r = validateCoupon({ ...base, firstPurchaseOnly: true }, 10000, now, { uses: 0, hasPaidOrder: true });
    expect(r).toMatchObject({ valid: false, reason: 'Este cupom vale só na primeira compra' });
    expect(
      validateCoupon({ ...base, firstPurchaseOnly: true }, 10000, now, { uses: 0, hasPaidOrder: false }).valid,
    ).toBe(true);
  });

  it('primeira compra vale uma vez, mesmo sem limite por cliente', () => {
    // Pedido anterior ainda aguardando pagamento já usou o cupom.
    const r = validateCoupon({ ...base, firstPurchaseOnly: true }, 10000, now, { uses: 1, hasPaidOrder: false });
    expect(r).toMatchObject({ valid: false, reason: 'Você já usou este cupom' });
  });

  it('sem os usos do cliente, as regras por cliente não são checadas', () => {
    expect(validateCoupon({ ...base, maxUsesPerCustomer: 1, firstPurchaseOnly: true }, 10000, now).valid).toBe(true);
  });
});

describe('taxa efetiva do parcelamento (CDC art. 52)', () => {
  it('sem juros dá zero', () => {
    expect(effectiveMonthlyRate(30000, 10000, 3)).toBe(0);
    expect(effectiveMonthlyRate(30000, 30000, 1)).toBe(0);
  });

  it('acha a taxa que faz as parcelas valerem o preço à vista', () => {
    // 4x com 1,99% sobre o total: R$ 1.000 vira 4 parcelas de R$ 254,98.
    const i = effectiveMonthlyRate(100000, 25498, 4);
    expect(i).toBeGreaterThan(0.0078);
    expect(i).toBeLessThan(0.0081);
    const pv = (25498 * (1 - (1 + i) ** -4)) / i;
    expect(Math.abs(pv - 100000)).toBeLessThan(1);
  });

  it('converte a taxa do mês para a do ano com juros compostos', () => {
    expect(annualRate(0.01)).toBeCloseTo(0.126825, 5);
    expect(annualRate(0)).toBe(0);
  });

  it('a dica de parcelas sem juros traz o total no cartão', () => {
    const hint = interestFreeHint(30000, { abacateFeeCardToCustomer: false });
    expect(hint).toEqual({ n: 3, perCents: 10000, totalCents: 30000 });
  });
});
