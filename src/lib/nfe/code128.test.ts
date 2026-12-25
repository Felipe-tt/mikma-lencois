import { describe, expect, it } from 'vitest';

import { code128c, _patterns } from './code128';

/** Lê de volta os módulos: confere padrões, dígito verificador e parada. */
function decode(mods: string): string {
  const widths: number[] = [];
  for (let i = 0; i < mods.length;) {
    let j = i;
    while (j < mods.length && mods[j] === mods[i]) j++;
    widths.push(j - i);
    i = j;
  }
  const symbols: number[] = [];
  for (let i = 0; i + 6 <= widths.length; i += 6) {
    const p = widths.slice(i, i + 6).join('');
    const v = _patterns.indexOf(p);
    if (v === -1) break;
    symbols.push(v);
  }
  const [start, ...resto] = symbols;
  expect(start).toBe(105);
  const data = resto.slice(0, -1);
  const check = resto[resto.length - 1];
  const sum = [start, ...data].reduce((a, v, i) => a + v * (i === 0 ? 1 : i), 0);
  expect(check).toBe(sum % 103);
  expect(widths.slice(-7).join('')).toBe('2331112');
  return data.map(v => String(v).padStart(2, '0')).join('');
}

describe('code128c', () => {
  it('cada padrão tem 11 módulos (parada 13) e não se repete', () => {
    _patterns.forEach((p, i) => expect([...p].reduce((a, c) => a + Number(c), 0)).toBe(i === 106 ? 13 : 11));
    expect(new Set(_patterns).size).toBe(107);
  });

  it('codifica a chave de 44 dígitos e lê de volta', () => {
    const accessKey = '42261212345678000190550010000000011000000019';
    const mods = code128c(accessKey);
    expect(mods.length).toBe(11 + 22 * 11 + 11 + 13);
    expect(decode(mods)).toBe(accessKey);
  });

  it('recusa número ímpar de dígitos ou letras', () => {
    expect(() => code128c('123')).toThrow();
    expect(() => code128c('12a4')).toThrow();
  });
});
