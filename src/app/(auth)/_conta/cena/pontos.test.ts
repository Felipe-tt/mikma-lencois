import { describe, expect, it } from 'vitest';

import { pontear, POR_PONTO, type Desenho } from './pontos';

function desenho(w: number, h: number, dentro: (x: number, y: number) => boolean): Desenho {
  const alfa = Uint8Array.from({ length: w * h }, (_, i) => (dentro(i % w, Math.floor(i / w)) ? 255 : 0));
  return { alfa, w, h, escala: 1, linha: 2, raio: 10, semente: 7 };
}
function borda(d: Desenho) {
  const conta = pontear(d);
  let r = conta.next();
  while (!r.done) r = conta.next();
  const p = r.value;
  return Array.from({ length: p.length / POR_PONTO }, (_, i) =>
    Array.from(p.slice(i * POR_PONTO, (i + 1) * POR_PONTO)),
  );
}

describe('pontos do bordado', () => {
  const haste = desenho(60, 140, (x, y) => x >= 20 && x < 40 && y >= 15 && y < 125);

  it('enche o traço de ponta a ponta, atravessado', () => {
    const pontos = borda(haste);
    const ys = pontos.map(p => (p[1] + p[3]) / 2);
    expect(Math.min(...ys)).toBeLessThan(25);
    expect(Math.max(...ys)).toBeGreaterThan(115);
    const atravessados = pontos.filter(([x1, y1, x2, y2]) => Math.abs(x2 - x1) > 2 * Math.abs(y2 - y1));
    expect(atravessados.length / pontos.length).toBeGreaterThan(0.85);
  });
  it('não borda fora da letra', () => {
    for (const [x1, , x2] of borda(haste)) {
      expect(Math.min(x1, x2)).toBeGreaterThan(16);
      expect(Math.max(x1, x2)).toBeLessThan(44);
    }
  });
  it('o pingo redondo tem uma direção só', () => {
    const pingo = borda(desenho(60, 60, (x, y) => Math.hypot(x - 30, y - 30) < 16)).filter(
      ([x1, y1, x2, y2]) => Math.hypot(x2 - x1, y2 - y1) > 12,
    );
    const angulos = pingo.map(([x1, y1, x2, y2]) => Math.atan((y2 - y1) / (x2 - x1)));
    expect(angulos.length).toBeGreaterThan(4);
    expect(Math.max(...angulos) - Math.min(...angulos)).toBeLessThan(0.4);
  });
  it('a mesma letra sai sempre igual, e desenho vazio não tem ponto', () => {
    expect(borda(haste)).toEqual(borda(haste));
    expect(borda(desenho(20, 20, () => false))).toEqual([]);
  });
});
