import { describe, it, expect } from 'vitest';

import { parseBRL, centsToInput, maskBRL, priceInputFromText } from './parseBRL';

describe('parseBRL', () => {
  it.each([
    ['1.299,90', 1299.9],
    ['189,90', 189.9],
    ['189.90', 189.9],
    ['49', 49],
    ['R$ 1.299,90', 1299.9],
    ['1299,9', 1299.9],
    ['1.299', 1299],
    ['12.345.678,00', 12345678],
    ['0,6', 0.6],
    ['1.299.90', 1299.9],
    [',5', 0.5],
    ['10,5', 10.5],
    ['1.234,56', 1234.56],
    ['R$ 0,99', 0.99],
    ['R$ 1.189,90', 1189.9],
    ['189', 189],
    ['0,5', 0.5],
    ['0', 0],
  ])('%s -> %s', (input, expected) => {
    expect(parseBRL(input)).toBeCloseTo(expected, 6);
  });

  it.each(['', '   ', 'R$', 'abc', '-10', '1,2,3', '12,345', '1.29,90', '1.2345'])('rejeita %s', input => {
    expect(parseBRL(input)).toBeNaN();
  });

  it('centsToInput usa vírgula', () => {
    expect(centsToInput(129990)).toBe('1299,90');
    expect(parseBRL(centsToInput(18990))).toBeCloseTo(189.9, 6);
  });

  it('maskBRL preenche da direita para a esquerda', () => {
    expect(maskBRL('8990')).toBe('89,90');
    expect(maskBRL('129990')).toBe('1.299,90');
    expect(maskBRL('R$ 89,90')).toBe('89,90');
    expect(maskBRL('0,00')).toBe('');
    expect(parseBRL(maskBRL('129990'))).toBeCloseTo(1299.9, 6);
  });
});

describe('priceInputFromText', () => {
  it('lê o ponto de milhar sem vírgula (antes "1.299" virava R$ 1,30)', () => {
    expect(priceInputFromText('1.299')).toBe('1299,00');
  });
  it('aceita R$, milhar com centavos e ponto decimal', () => {
    expect(priceInputFromText('R$ 1.299,90')).toBe('1299,90');
    expect(priceInputFromText('189.90')).toBe('189,90');
    expect(priceInputFromText(' 49 ')).toBe('49,00');
  });
  it('devolve vazio para o que não dá para ler', () => {
    expect(priceInputFromText(undefined)).toBe('');
    expect(priceInputFromText('grátis')).toBe('');
    expect(priceInputFromText('0')).toBe('');
    expect(priceInputFromText('1,2,3')).toBe('');
  });
});
