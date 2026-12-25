import { describe, expect, it } from 'vitest';

import { providerErrorBody } from './sentryPrivacy';

describe('providerErrorBody', () => {
  it('não manda a resposta de sucesso, que traz os dados do cliente', () => {
    expect(providerErrorBody(true, '{"data":{"customer":{"taxId":"12345678909"}}}')).toBeUndefined();
  });

  it('manda o erro sem e-mail, CPF ou telefone', () => {
    const body =
      '{"error":"taxId 123.456.789-09 inválido","email":"ana.silva@gmail.com","cellphone":"(47) 99999-1234"}';
    const out = providerErrorBody(false, body)!;
    expect(out).toContain('inválido');
    expect(out).not.toMatch(/123\.456|ana\.silva|99999/);
    expect(out).toContain('[e-mail]');
    expect(out).toContain('[número]');
  });

  it('mantém datas e valores e corta no tamanho pedido', () => {
    expect(providerErrorBody(false, '{"amount":18990,"at":"2026-12-16T10:00:00Z"}')).toBe(
      '{"amount":18990,"at":"2026-12-16T10:00:00Z"}',
    );
    expect(providerErrorBody(false, 'x'.repeat(50), 10)).toBe('x'.repeat(10));
  });
});
