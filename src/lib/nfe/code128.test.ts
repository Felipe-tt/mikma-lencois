import { describe, expect, it } from 'vitest';

import { code128c, _padroes } from './code128';

/** Lê de volta os módulos: confere padrões, dígito verificador e parada. */
function decodificar(mods: string): string {
  const larguras: number[] = [];
  for (let i = 0; i < mods.length;) {
    let j = i;
    while (j < mods.length && mods[j] === mods[i]) j++;
    larguras.push(j - i);
    i = j;
  }
  const simbolos: number[] = [];
  for (let i = 0; i + 6 <= larguras.length; i += 6) {
    const p = larguras.slice(i, i + 6).join('');
    const v = _padroes.indexOf(p);
    if (v === -1) break;
    simbolos.push(v);
  }
  const [start, ...resto] = simbolos;
  expect(start).toBe(105);
  const dados = resto.slice(0, -1);
  const check = resto[resto.length - 1];
  const soma = [start, ...dados].reduce((a, v, i) => a + v * (i === 0 ? 1 : i), 0);
  expect(check).toBe(soma % 103);
  expect(larguras.slice(-7).join('')).toBe('2331112');
  return dados.map(v => String(v).padStart(2, '0')).join('');
}

describe('code128c', () => {
  it('cada padrão tem 11 módulos (parada 13) e não se repete', () => {
    _padroes.forEach((p, i) => expect([...p].reduce((a, c) => a + Number(c), 0)).toBe(i === 106 ? 13 : 11));
    expect(new Set(_padroes).size).toBe(107);
  });

  it('codifica a chave de 44 dígitos e lê de volta', () => {
    const chave = '42261212345678000190550010000000011000000019';
    const mods = code128c(chave);
    expect(mods.length).toBe(11 + 22 * 11 + 11 + 13);
    expect(decodificar(mods)).toBe(chave);
  });

  it('recusa número ímpar de dígitos ou letras', () => {
    expect(() => code128c('123')).toThrow();
    expect(() => code128c('12a4')).toThrow();
  });
});
