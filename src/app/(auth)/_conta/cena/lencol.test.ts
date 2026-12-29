import { describe, expect, it } from 'vitest';

import { luzDe, naJanela, ondeCai, sobreAEtiqueta } from './luz';
import { dobrar, type Pano } from './relevo';

function relevo(p: Pano) {
  const conta = dobrar(p);
  let r = conta.next();
  while (!r.done) r = conta.next();
  return r.value;
}
const { dir } = luzDe('manha', false);

describe('relevo do lençol', () => {
  it('a grade cobre a página inteira e não cresce com a tela', () => {
    for (const [W, H, largo] of [
      [390, 844, false],
      [320, 1900, false],
      [2560, 1440, true],
    ] as const) {
      const r = relevo({ W, H, V: Math.min(H, 1440), largo, luz: dir });
      expect(r.gx * r.casa).toBeGreaterThanOrEqual(W);
      expect(r.gy * r.casa).toBeGreaterThanOrEqual(H);
      expect(r.gx * r.gy).toBeLessThan(38_000);
      expect(r.altura).toHaveLength(r.gx * r.gy * 4);
    }
  });
  it('tem dobra de verdade: encosta, vale e sombra', () => {
    const r = relevo({ W: 390, H: 844, V: 844, largo: false, luz: dir });
    const canal = (a: Uint8Array, c: number) => a.filter((_, i) => i % 4 === c);
    const sx = canal(r.inclinacao, 0);
    expect(Math.max(...sx) - Math.min(...sx)).toBeGreaterThan(40);
    expect(Math.min(...canal(r.altura, 2))).toBeLessThan(120);
  });
});

describe('luz da janela', () => {
  const cel = { W: 390, V: 844, largo: false, etiqueta: { x: 24, y: 42, w: 342, h: 370 } };

  it('cai na etiqueta e não chega ao pé do formulário', () => {
    for (const escuro of [false, true]) {
      const j = ondeCai(cel, escuro);
      let naEtiqueta = 0;
      for (let x = 24; x < 366; x += 6) {
        for (let y = 42; y < 412; y += 6) naEtiqueta = Math.max(naEtiqueta, naJanela(j, 844, x, y));
      }
      expect(naEtiqueta).toBeGreaterThan(0.9);
      expect(naJanela(j, 844, 300, 800)).toBeLessThan(0.02);
    }
  });
  it('fora dela a etiqueta escurece, mas não some', () => {
    for (const escuro of [false, true]) {
      const luz = luzDe('noite', escuro);
      const [sombra, claro] = [0, 1].map(d => Math.max(...sobreAEtiqueta(luz, d)));
      expect(claro).toBeCloseTo(255);
      expect(sombra).toBeLessThan(230);
      expect(sombra).toBeGreaterThan(110);
    }
  });
});
