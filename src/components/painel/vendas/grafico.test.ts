import { describe, expect, it } from 'vitest';

import { shortReais, scaleTop } from './grafico';

describe('escala do gráfico', () => {
  it('topo redondo logo acima do maior valor', () => {
    expect(scaleTop(0)).toBe(10_000);
    expect(scaleTop(18_990)).toBe(20_000);
    expect(scaleTop(124_000)).toBe(150_000);
    expect(scaleTop(310_000)).toBe(400_000);
    expect(scaleTop(100_000)).toBe(100_000);
  });

  it('rótulo curto em reais', () => {
    expect(shortReais(80_000)).toBe('R$ 800');
    expect(shortReais(150_000)).toBe('R$ 1,5 mil');
    expect(shortReais(1_200_000)).toBe('R$ 12 mil');
  });
});
