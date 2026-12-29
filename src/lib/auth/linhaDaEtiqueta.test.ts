import { describe, expect, it } from 'vitest';

import { linhaDaEtiqueta } from './linhaDaEtiqueta';

const agora = new Date(2026, 11, 29);

describe('linhaDaEtiqueta', () => {
  it('conta nova recebe as boas-vindas, nunca "Cliente desde"', () => {
    expect(linhaDaEtiqueta(true, agora, agora)).toBe('Boas-vindas à Mikma');
    expect(linhaDaEtiqueta(true, null, agora)).toBe('Boas-vindas à Mikma');
  });
  it('conta deste mês não mostra o mês atual', () => {
    expect(linhaDaEtiqueta(false, new Date(2026, 11, 2), agora)).toBe('Que bom ter você de volta');
    expect(linhaDaEtiqueta(false, null, agora)).toBe('Que bom ter você de volta');
  });
  it('conta de antes mostra desde quando', () => {
    expect(linhaDaEtiqueta(false, new Date(2025, 11, 2), agora)).toBe('Cliente desde dezembro de 2025');
  });
});
