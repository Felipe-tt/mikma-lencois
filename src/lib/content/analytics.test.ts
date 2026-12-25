import { describe, expect, it } from 'vitest';

import { hasSensitiveParams } from './analytics';

describe('hasSensitiveParams', () => {
  it('acha e-mail, token e código de acesso de pedido', () => {
    expect(hasSensitiveParams('?email=a%40b.com&token=abc')).toBe(true);
    expect(hasSensitiveParams('?step=password&email=a%40b.com')).toBe(true);
    expect(hasSensitiveParams('?acesso=xyz')).toBe(true);
    expect(hasSensitiveParams(new URLSearchParams({ token: '1' }))).toBe(true);
  });

  it('deixa passar o resto', () => {
    expect(hasSensitiveParams('')).toBe(false);
    expect(hasSensitiveParams('?q=lencol&utm_source=instagram')).toBe(false);
    expect(hasSensitiveParams(new URLSearchParams('pago=1'))).toBe(false);
  });
});
