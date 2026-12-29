import { describe, expect, it } from 'vitest';

import { primeiroNome } from './primeiroNome';

describe('primeiroNome', () => {
  it('borda só o primeiro nome', () => {
    expect(primeiroNome('  Rita de Cássia Souza ')).toBe('Rita');
    expect(primeiroNome('')).toBe('');
  });
  it('conta letras como a pessoa vê, com acento escrito em dois códigos', () => {
    expect(primeiroNome('Conceic\u0327a\u0303o Alves')).toBe('Conceição');
    expect(primeiroNome('J')).toBe('J');
  });
  it('nome composto cabe inteiro ou fica só a primeira parte; comprido demais é cortado', () => {
    expect(primeiroNome('Ana-Clara Dias')).toBe('Ana-Clara');
    expect(primeiroNome('Maximiliano-Augusto Reis')).toBe('Maximiliano');
    expect(primeiroNome('Abcdefghijklmnopqrs')).toBe('Abcdefghijklmn');
  });
});
