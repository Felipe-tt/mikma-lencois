import { describe, expect, it } from 'vitest';

import { isExtraCharge } from './extraCharge';

describe('isExtraCharge', () => {
  const payment = { txId: 'pix_a', checkoutId: 'bill_a', lateCaptureTxId: 'pix_late', duplicateTxIds: ['pix_b'] };

  it('cobrança paga em dobro é extra', () => {
    expect(isExtraCharge(payment, 'pix_b')).toBe(true);
  });

  it('a cobrança que pagou o pedido não é extra', () => {
    expect(isExtraCharge(payment, 'pix_a')).toBe(false);
    expect(isExtraCharge(payment, 'bill_a')).toBe(false);
    expect(isExtraCharge(payment, 'pix_late')).toBe(false);
  });

  it('desconhecida ou sem dados segue o caminho normal', () => {
    expect(isExtraCharge(payment, 'pix_x')).toBe(false);
    expect(isExtraCharge(undefined, 'pix_b')).toBe(false);
    expect(isExtraCharge(payment, '')).toBe(false);
  });
});
