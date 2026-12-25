import { describe, expect, it, vi } from 'vitest';

import { logErroPagamento } from './erroPagamento';

describe('logErroPagamento', () => {
  it('guarda o motivo e mascara CPF, telefone e e-mail', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    logErroPagamento('estorno-pix', 400, 'Chave 123.456.789-09 de maria@x.com (47) 99999-1234 inválida');
    const linha = log.mock.calls[0].join(' ');
    expect(linha).toContain('[estorno-pix]');
    expect(linha).toContain('400');
    expect(linha).toContain('inválida');
    expect(linha).not.toMatch(/123\.456|maria@|99999/);
    log.mockRestore();
  });

  it('corta texto longo', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    logErroPagamento('refund', 500, 'x'.repeat(5000));
    expect(String(log.mock.calls[0][2]).length).toBe(300);
    log.mockRestore();
  });
});
