import { describe, expect, it } from 'vitest';

import { MAPA_H, MAPA_W, focosDoMapa, nitidez } from './atencao';

function mapa(quentes: Array<[number, number, number?]>, g = 0) {
  const d = new Uint8Array(MAPA_W * MAPA_H * 4);
  for (let p = 0; p < MAPA_W * MAPA_H; p++) d[p * 4 + 1] = g;
  for (const [x, y, v = 200] of quentes) d[(y * MAPA_W + x) * 4] = v;
  return d;
}

describe('mapa de atenção', () => {
  it('junta células vizinhas num foco, em pixels do vídeo', () => {
    const f = focosDoMapa(
      mapa([
        [10, 5],
        [11, 5],
        [10, 6],
        [11, 6],
      ]),
      1920,
      1080,
    );
    expect(f).toHaveLength(1);
    expect(f[0].caixa).toEqual({ x: 120, y: 60, w: 24, h: 24 });
  });

  it('célula sozinha é ruído e grupo grande é etiqueta perto', () => {
    const grande: Array<[number, number]> = [];
    for (let y = 20; y < 40; y++) for (let x = 50; x < 70; x++) grande.push([x, y]);
    expect(focosDoMapa(mapa([[3, 3], ...grande]), 1920, 1080)).toHaveLength(0);
  });

  it('ignora o que já foi lido e fica com os mais fortes', () => {
    const quentes: Array<[number, number, number]> = [];
    for (let i = 0; i < 6; i++) quentes.push([i * 20, 10, 150 + i * 10], [i * 20 + 1, 10, 150 + i * 10]);
    const f = focosDoMapa(mapa(quentes), 1920, 1080, [{ x: 100 * 12, y: 100, w: 40, h: 40 }]);
    expect(f).toHaveLength(4);
    expect(f[0].caixa.x).toBe(80 * 12);
  });

  it('nitidez só conta células com contraste', () => {
    expect(nitidez(mapa([]))).toBeNull();
    expect(nitidez(mapa([], 128))).toBeCloseTo(128 / 255, 5);
  });
});
