import { describe, expect, it } from 'vitest';

import { comum, em, pt, total, tracar, type Campo, type Destino, type Medidas } from './caminho';

const celular: Medidas = {
  W: 390,
  H: 844,
  largo: false,
  barra: 58,
  etiqueta: { x: 24, y: 42, w: 342, h: 330, vies: 25 },
  naEtiqueta: (u, v) => pt(24 + u, 42 + v),
};
const lado = (W: number, xCampo: number): [Medidas, Campo] => [
  {
    W,
    H: 800,
    largo: true,
    barra: 94,
    etiqueta: { x: 40, y: 68, w: W * 0.46, h: 600, vies: 42 },
    naEtiqueta: (u, v) => pt(40 + u, 68 + v),
  },
  { x0: xCampo, x1: W - 24, y: 430 },
];
const campo: Campo = { x0: 24, x1: 366, y: 640 };
const para = (tipo: Destino['tipo'], c: Campo | null = campo): Destino => ({ tipo, campo: c, inicio: pt(60, 200) });

describe('caminho da linha', () => {
  it('é uma linha só: cada trecho começa onde o anterior parou', () => {
    for (const tipo of ['campo', 'nome', 'fim'] as const) {
      const S = tracar(celular, para(tipo));
      S.slice(1).forEach((s, i) => expect(s.a).toEqual(S[i].b));
      expect(total(S)).toBeGreaterThan(0);
    }
  });
  it('passa embaixo do campo e, no nome, termina no bordado', () => {
    expect(tracar(celular, para('campo')).at(-1)).toMatchObject({ tipo: 'campo', a: pt(24, 640) });
    expect(tracar(celular, para('nome')).at(-1)).toMatchObject({ tipo: 'dentro', b: pt(60, 200) });
  });
  it('sem campo na tela a agulha espera na margem', () => {
    expect(tracar(celular, para('campo', null)).some(s => s.tipo === 'campo')).toBe(false);
  });
  it('com pouco espaço dos lados, nenhuma curva sai da tela', () => {
    const [m, c] = lado(640, 350);
    for (const s of tracar(m, para('nome', c)).slice(1)) {
      for (let f = 0; f <= 1; f += 0.05) {
        const p = em(s, f, { folga: 0, tensao: 1.25, toque: { ha: 9, c: 0.5, f: 0 } });
        expect(p.x).toBeLessThan(640);
      }
    }
  });
  it('de um passo para outro a linha só volta até onde os caminhos se separam', () => {
    const A = tracar(celular, para('campo'));
    const B = tracar(celular, para('campo', { ...campo, y: 500 }));
    expect(comum(A, A)).toBeCloseTo(total(A));
    expect(comum(A, B)).toBeCloseTo(A[0].L);
  });
  it('frouxa, a linha cede para baixo do campo; esticada, fica reta', () => {
    const s = tracar(celular, para('campo'))[2];
    const calmo = { tensao: 0, toque: { ha: 9, c: 0.5, f: 0 } };
    expect(em(s, 0.5, { ...calmo, folga: 0 }).y).toBe(640);
    expect(em(s, 0.5, { ...calmo, folga: 1 }).y).toBeGreaterThan(645);
  });
});
