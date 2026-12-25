import { describe, expect, it } from 'vitest';

import { accountCpf, accountPayer } from './accountCpf';

describe('cpfDaConta', () => {
  it('usa o CPF do cadastro quando o informado é o mesmo', () => {
    expect(accountCpf('52998224725', '529.982.247-25')).toEqual({ ok: true, taxId: '52998224725' });
  });

  it('CPF diferente do cadastro: 409', () => {
    expect(accountCpf('52998224725', '11144477735')).toMatchObject({ ok: false, status: 409, code: 'CPF_MISMATCH' });
  });

  it.each([undefined, '', '123', '11111111111', 42])('sem CPF válido no cadastro (%s): 400', saved => {
    expect(accountCpf(saved, '52998224725')).toMatchObject({ ok: false, status: 400, code: 'CPF_REQUIRED' });
  });
});

describe('pagadorDaConta', () => {
  const profile = { name: 'Ana Souza', email: 'ana@exemplo.com', cpf: '52998224725', phone: '11987654321' };

  it('nome e celular do cadastro, não os do corpo', () => {
    expect(accountPayer(profile, '529.982.247-25')).toEqual({
      ok: true,
      pagador: { name: 'Ana Souza', email: 'ana@exemplo.com', taxId: '52998224725', cellphone: '11987654321' },
    });
  });

  it('e-mail do login quando o cadastro não tem', () => {
    const r = accountPayer({ ...profile, email: undefined }, '52998224725', 'login@exemplo.com');
    expect(r.ok && r.pagador.email).toBe('login@exemplo.com');
  });

  it('CPF diferente continua 409', () => {
    expect(accountPayer(profile, '11144477735')).toMatchObject({ ok: false, code: 'CPF_MISMATCH' });
  });

  it.each([{ phone: '' }, { phone: '123' }, { name: '', displayName: '' }])(
    'cadastro incompleto (%o): 400',
    missing => {
      expect(accountPayer({ ...profile, ...missing }, '52998224725')).toMatchObject({
        ok: false,
        status: 400,
        code: 'PROFILE_INCOMPLETE',
      });
    },
  );
});
