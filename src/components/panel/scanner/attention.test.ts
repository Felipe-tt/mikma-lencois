import { describe, expect, it } from 'vitest';

import { MAP_H, MAP_W, spotsFromMap, sharpness } from './attention';

function heatMap(hotSpots: Array<[number, number, number?]>, g = 0) {
  const d = new Uint8Array(MAP_W * MAP_H * 4);
  for (let p = 0; p < MAP_W * MAP_H; p++) d[p * 4 + 1] = g;
  for (const [x, y, v = 200] of hotSpots) d[(y * MAP_W + x) * 4] = v;
  return d;
}

describe('mapa de atenção', () => {
  it('junta células vizinhas num foco, em pixels do vídeo', () => {
    const f = spotsFromMap(
      heatMap([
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
    const big: Array<[number, number]> = [];
    for (let y = 20; y < 40; y++) for (let x = 50; x < 70; x++) big.push([x, y]);
    expect(spotsFromMap(heatMap([[3, 3], ...big]), 1920, 1080)).toHaveLength(0);
  });

  it('ignora o que já foi lido e fica com os mais fortes', () => {
    const hotSpots: Array<[number, number, number]> = [];
    for (let i = 0; i < 6; i++) hotSpots.push([i * 20, 10, 150 + i * 10], [i * 20 + 1, 10, 150 + i * 10]);
    const f = spotsFromMap(heatMap(hotSpots), 1920, 1080, [{ x: 100 * 12, y: 100, w: 40, h: 40 }]);
    expect(f).toHaveLength(4);
    expect(f[0].caixa.x).toBe(80 * 12);
  });

  it('nitidez só conta células com contraste', () => {
    expect(sharpness(heatMap([]))).toBeNull();
    expect(sharpness(heatMap([], 128))).toBeCloseTo(128 / 255, 5);
  });
});
