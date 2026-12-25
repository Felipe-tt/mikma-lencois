import { describe, expect, it } from 'vitest';

import { reaisCurto, topoDaEscala } from './grafico';

describe('escala do gráfico', () => {
  it('topo redondo logo acima do maior valor', () => {
    expect(topoDaEscala(0)).toBe(10_000);
    expect(topoDaEscala(18_990)).toBe(20_000);
    expect(topoDaEscala(124_000)).toBe(150_000);
    expect(topoDaEscala(310_000)).toBe(400_000);
    expect(topoDaEscala(100_000)).toBe(100_000);
  });

  it('rótulo curto em reais', () => {
    expect(reaisCurto(80_000)).toBe('R$ 800');
    expect(reaisCurto(150_000)).toBe('R$ 1,5 mil');
    expect(reaisCurto(1_200_000)).toBe('R$ 12 mil');
  });
});
