import { describe, expect, it, vi } from 'vitest';

import { logPaymentError } from './erroPagamento';

describe('logErroPagamento', () => {
  it('guarda o motivo e mascara CPF, telefone e e-mail', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    logPaymentError('estorno-pix', 400, 'Chave 123.456.789-09 de maria@x.com (47) 99999-1234 inválida');
    const line = log.mock.calls[0].join(' ');
    expect(line).toContain('[estorno-pix]');
    expect(line).toContain('400');
    expect(line).toContain('inválida');
    expect(line).not.toMatch(/123\.456|maria@|99999/);
    log.mockRestore();
  });

  it('corta texto longo', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    logPaymentError('refund', 500, 'x'.repeat(5000));
    expect(String(log.mock.calls[0][2]).length).toBe(300);
    log.mockRestore();
  });
});
