import { describe, it, expect } from 'vitest';

import { returnOrigin } from './returnOrigin';

describe('returnOrigin', () => {
  it('aceita o site, o www e o teste local', () => {
    expect(returnOrigin('https://mikma.com.br')).toBe('https://mikma.com.br');
    expect(returnOrigin('https://www.mikma.com.br')).toBe('https://www.mikma.com.br');
    expect(returnOrigin('http://localhost:3200')).toBe('http://localhost:3200');
  });
  it('qualquer outra origem vira o site', () => {
    expect(returnOrigin(null)).toBe('https://mikma.com.br');
    expect(returnOrigin('https://evil.example')).toBe('https://mikma.com.br');
    expect(returnOrigin('https://mikma.com.br.evil.example')).toBe('https://mikma.com.br');
    expect(returnOrigin('http://localhost.evil.example')).toBe('https://mikma.com.br');
    expect(returnOrigin('null')).toBe('https://mikma.com.br');
  });
});
