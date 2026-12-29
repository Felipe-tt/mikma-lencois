import { describe, expect, it } from 'vitest';

import { textoDoCampo } from './foto';
import { luzDe, ondeCai } from './luz';
import type { Medidas } from './medidas';
import { criarRelevo } from './relevo';
import { andamento, criarFolha, NUMEROS } from './virada';

const tela = (W: number, H: number, largo: boolean): Medidas => ({
  W,
  H,
  V: Math.min(H, 1440),
  largo,
  etiqueta: largo ? { x: 850, y: 260, w: 446, h: 384 } : { x: 50, y: 100, w: 290, h: 180 },
  forma: largo ? { x: 130, y: 250, w: 460, h: 440 } : { x: 22, y: 410, w: 346, h: 390 },
  links: [{ x: 22, y: 6, w: 120, h: 44 }],
});

describe('relevo do lençol', () => {
  it('a grade cobre a página inteira e não cresce com a tela', () => {
    for (const [W, H, largo] of [
      [390, 844, false],
      [320, 1900, false],
      [2560, 1440, true],
    ] as const) {
      const r = criarRelevo(tela(W, H, largo), luzDe('manha', false, largo).dir);
      expect(r.gx * r.casa).toBeGreaterThanOrEqual(W);
      expect(r.gy * r.casa).toBeGreaterThanOrEqual(H);
      expect(r.gx * r.gy).toBeLessThan(38_000);
    }
  });
  it('é mais liso embaixo do texto do que em volta', () => {
    const m = tela(390, 844, false);
    const r = criarRelevo(m, luzDe('manha', false, false).dir);
    const { calma } = r.assentar(r.dobrar(0), m);
    expect(r.folga(calma, 195, 600)).toBeLessThan(0.2);
    expect(r.folga(calma, 385, 330)).toBeGreaterThan(0.5);
  });
  it('o que o dedo afundou volta sozinho e para de gastar quadro', () => {
    const r = criarRelevo(tela(390, 844, false), luzDe('manha', false, false).dir);
    r.apertar(300, 300, 40, 0, 0);
    expect(r.relaxar(0.016)).toBe(true);
    let quadros = 0;
    while (r.relaxar(0.033) && quadros < 1000) quadros++;
    expect(quadros).toBeLessThan(400);
  });
});

describe('luz', () => {
  it('no fim a janela vai para cima do nome', () => {
    const m = tela(390, 844, false);
    const alvo = { x: 22, y: 500, w: 346, h: 160 };
    for (const escuro of [false, true]) {
      expect(ondeCai(m, escuro, alvo)[1]).toBe(580);
      expect(ondeCai(m, escuro)[1]).toBeLessThan(400);
    }
  });
});

describe('folha que vira', () => {
  const casos = [
    { W: 390, topo: 0, pe: 844, largo: false },
    { W: 1440, topo: 0, pe: 900, largo: true },
  ];
  const pontos = (f: Float32Array) =>
    Array.from({ length: f.length / NUMEROS }, (_, i) => Array.from(f.subarray(i * NUMEROS, (i + 1) * NUMEROS)));

  it('começa deitada, cobrindo a tela, e termina toda fora dela', () => {
    for (const area of casos) {
      const f = criarFolha(area);
      for (const [x, y, z, , , , , , , mx, my] of pontos(f.mover(0).pontos)) {
        expect(z).toBe(0);
        expect(Math.abs(x - mx) + Math.abs(y - my)).toBeLessThan(0.01);
      }
      for (const [x, y, , , , , , , , mx, my] of pontos(f.mover(1).pontos)) {
        // Só importa o tecido que existe: o canto é o fim dele.
        const existe = area.largo ? mx > -16 : mx < area.W + 16;
        if (existe && my < area.pe + 16) expect(x < 0 || y < 0 || x > area.W || y > area.pe).toBe(true);
      }
    }
  });
  it('no meio está no ar e dobrada, sem rasgar nem esticar demais', () => {
    for (const area of casos) {
      const f = criarFolha(area);
      const p = pontos(f.mover(0.5).pontos);
      expect(Math.max(...p.map(v => v[2]))).toBeGreaterThan(60);
      // O tecido virou: em algum ponto o avesso olha para cima.
      expect(p.some(v => v[3] * v[7] - v[4] * v[6] < -0.5)).toBe(true);
      for (const v of p) {
        for (const e of [3, 6]) expect(Math.hypot(v[e], v[e + 1], v[e + 2])).toBeLessThan(2.4);
      }
    }
  });
  it('só anda para a frente', () => {
    for (let t = 0; t < 1; t += 0.05) expect(andamento(t + 0.05)).toBeGreaterThan(andamento(t));
    expect(andamento(1)).toBeCloseTo(1);
  });
});

describe('foto do passo', () => {
  const campo = { type: 'email', value: 'rita@exemplo.com', placeholder: 'nome@exemplo.com', autocomplete: 'email' };
  it('leva o e-mail digitado ou a dica do campo', () => {
    expect(textoDoCampo(campo)).toBe('rita@exemplo.com');
    expect(textoDoCampo({ ...campo, value: '' })).toBe('nome@exemplo.com');
  });
  it('a senha nunca, nem à mostra', () => {
    for (const type of ['password', 'text']) {
      for (const autocomplete of ['current-password', 'new-password']) {
        expect(textoDoCampo({ type, autocomplete, value: 'segredo123', placeholder: '' })).toBe('');
      }
    }
  });
});
