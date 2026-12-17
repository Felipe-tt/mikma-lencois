import { describe, expect, it } from 'vitest';
import { cpfDaConta } from './cpfDaConta';

describe('cpfDaConta', () => {
  it('usa o CPF do cadastro quando o informado é o mesmo', () => {
    expect(cpfDaConta('52998224725', '529.982.247-25')).toEqual({ ok: true, taxId: '52998224725' });
  });

  it('CPF diferente do cadastro: 409', () => {
    expect(cpfDaConta('52998224725', '11144477735')).toMatchObject({ ok: false, status: 409, code: 'CPF_MISMATCH' });
  });

  it.each([undefined, '', '123', '11111111111', 42])('sem CPF válido no cadastro (%s): 400', salvo => {
    expect(cpfDaConta(salvo, '52998224725')).toMatchObject({ ok: false, status: 400, code: 'CPF_REQUIRED' });
  });
});
