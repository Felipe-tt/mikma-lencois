import { describe, expect, it } from 'vitest';

import { couponStopped, reactivatedText } from './couponText';

const coupon = { maxUses: 10, usedCount: 3 };

describe('cupom reativado', () => {
  it('dentro do prazo e com usos sobrando: vale', () => {
    expect(couponStopped(coupon)).toBeNull();
    expect(couponStopped({ maxUses: 0, usedCount: 500, expiresAt: '2999-12-31' })).toBeNull();
    expect(reactivatedText('NATAL10', null)).toContain('Já vale na loja');
  });

  it('vencido ou esgotado: diz o que mudar, sem prometer que vale', () => {
    expect(couponStopped({ ...coupon, expiresAt: '2020-01-01' })).toBe('expired');
    expect(couponStopped({ ...coupon, usedCount: 10 })).toBe('soldOut');
    for (const stopped of ['expired', 'soldOut'] as const) {
      const text = reactivatedText('NATAL10', stopped);
      expect(text).toContain('Toque em Mudar');
      expect(text).not.toContain('Já vale');
    }
  });
});
