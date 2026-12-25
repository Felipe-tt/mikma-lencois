import { describe, expect, it } from 'vitest';

import { sameSecret } from './sameSecret';

describe('comparação de segredo', () => {
  it('igual só quando os dois textos são idênticos', () => {
    expect(sameSecret('a'.repeat(43), 'a'.repeat(43))).toBe(true);
    expect(sameSecret('a'.repeat(43), 'a'.repeat(42) + 'b')).toBe(false);
    expect(sameSecret('abc', 'abcd')).toBe(false);
    expect(sameSecret('ção', 'cao')).toBe(false);
  });

  it('nada guardado, vazio ou que não é texto nunca confere', () => {
    expect(sameSecret('', '')).toBe(false);
    expect(sameSecret(undefined, 'x')).toBe(false);
    expect(sameSecret(null, null)).toBe(false);
    expect(sameSecret('x', 1)).toBe(false);
  });
});
