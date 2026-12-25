import { describe, expect, it } from 'vitest';

import { cpfDaConta, pagadorDaConta } from './cpfDaConta';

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

describe('pagadorDaConta', () => {
  const perfil = { name: 'Ana Souza', email: 'ana@exemplo.com', cpf: '52998224725', phone: '11987654321' };

  it('nome e celular do cadastro, não os do corpo', () => {
    expect(pagadorDaConta(perfil, '529.982.247-25')).toEqual({
      ok: true,
      pagador: { name: 'Ana Souza', email: 'ana@exemplo.com', taxId: '52998224725', cellphone: '11987654321' },
    });
  });

  it('e-mail do login quando o cadastro não tem', () => {
    const r = pagadorDaConta({ ...perfil, email: undefined }, '52998224725', 'login@exemplo.com');
    expect(r.ok && r.pagador.email).toBe('login@exemplo.com');
  });

  it('CPF diferente continua 409', () => {
    expect(pagadorDaConta(perfil, '11144477735')).toMatchObject({ ok: false, code: 'CPF_MISMATCH' });
  });

  it.each([{ phone: '' }, { phone: '123' }, { name: '', displayName: '' }])('cadastro incompleto (%o): 400', falta => {
    expect(pagadorDaConta({ ...perfil, ...falta }, '52998224725')).toMatchObject({
      ok: false,
      status: 400,
      code: 'PROFILE_INCOMPLETE',
    });
  });
});
