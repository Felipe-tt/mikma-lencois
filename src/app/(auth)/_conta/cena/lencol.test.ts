import { describe, expect, it } from 'vitest';

import { textoDoCampo } from './foto';
import { luzDe, ondeCai, saltaAosOlhos } from './luz';
import type { Medidas } from './medidas';
import { andamento, criarOnda } from './onda';
import { criarRelevo } from './relevo';

const MANHA = { altura: 30, subindo: true };
const tela = (W: number, H: number, largo: boolean): Medidas => ({
  z: 1,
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
      const r = criarRelevo(tela(W, H, largo), luzDe(MANHA, false, false, largo).dir);
      expect(r.gx * r.casa).toBeGreaterThanOrEqual(W);
      expect(r.gy * r.casa).toBeGreaterThanOrEqual(H);
      expect(r.gx * r.gy).toBeLessThan(38_000);
    }
  });
  it('é mais liso embaixo do texto do que em volta', () => {
    const m = tela(390, 844, false);
    const r = criarRelevo(m, luzDe(MANHA, false, false, false).dir);
    const { calma } = r.assentar(r.dobrar(), m);
    expect(r.folga(calma, 195, 600)).toBeLessThan(0.2);
    expect(r.folga(calma, 385, 330)).toBeGreaterThan(0.5);
  });
  it('o que o dedo afundou volta sozinho e para de gastar quadro', () => {
    const r = criarRelevo(tela(390, 844, false), luzDe(MANHA, false, false, false).dir);
    r.apertar(300, 300, 40, 0, 0);
    expect(r.relaxar(0.016)).toBe(true);
    let quadros = 0;
    while (r.relaxar(0.033) && quadros < 1000) quadros++;
    expect(quadros).toBeLessThan(400);
  });
});

describe('luz', () => {
  const soma = (v: readonly number[]) => v.reduce((a, b) => a + b, 0);
  it('muda aos poucos: em meio minuto de sol nada salta, a não ser quando as letras viram claras', () => {
    for (const subindo of [true, false]) {
      for (const [de, ate, noite] of [
        [-5, 89, false],
        [-30, -5, true],
      ] as const) {
        for (let a = de; a < ate; a += 0.1) {
          const [x, y] = [a, a + 0.1].map(altura => luzDe({ altura, subindo }, noite, false, false));
          expect(saltaAosOlhos(x, y)).toBe(false);
        }
      }
    }
  });
  it('dá para ler: pano claro com letra escura até escurecer, e pano escuro com letra clara depois', () => {
    for (let altura = -5; altura < 89; altura += 1) {
      const { ambiente } = luzDe({ altura, subindo: false }, false, false, false);
      expect(soma(ambiente) / 3).toBeGreaterThan(0.28);
    }
    for (let altura = -40; altura <= -5; altura += 1) {
      const { ambiente, chave } = luzDe({ altura, subindo: false }, true, false, false);
      expect((soma(ambiente) + soma(chave)) / 3).toBeLessThan(0.2);
    }
  });
  it('no fim a janela vai para cima do nome', () => {
    const m = tela(390, 844, false);
    const alvo = { x: 22, y: 500, w: 346, h: 160 };
    for (const escuro of [false, true]) {
      expect(ondeCai(m, escuro, alvo)[1]).toBe(580);
      expect(ondeCai(m, escuro)[1]).toBeLessThan(400);
    }
  });
});

describe('onda da troca de passo', () => {
  it('atravessa a tela inteira, dos dois lados', () => {
    for (const m of [tela(390, 844, false), tela(1440, 900, true), tela(3440, 1440, true)]) {
      for (const ida of [true, false]) {
        const o = criarOnda(m, 0, ida);
        const pontas = [0, m.W].flatMap(x => [0, m.V].map(y => (x * 0.94 + y * 0.342) * (ida ? 1 : -1)));
        const [ini, largura] = o.pano(0);
        expect(ini + largura).toBeLessThan(Math.min(...pontas));
        expect(o.pano(1)[0] - largura * 3).toBeGreaterThan(Math.max(...pontas));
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
