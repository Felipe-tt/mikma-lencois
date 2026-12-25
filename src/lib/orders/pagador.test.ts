import { describe, expect, it } from 'vitest';

import { pagadorCompleto, pagadorDoCadastro } from './pagador';

describe('pagadorDoCadastro', () => {
  it('usa o name do checkout antes do displayName, como o pedido', () => {
    const p = pagadorDoCadastro({
      name: 'Ana Souza',
      displayName: 'Ana',
      email: 'ana@exemplo.com',
      cpf: '529.982.247-25',
      phone: '(11) 98765-4321',
    });
    expect(p).toEqual({ name: 'Ana Souza', email: 'ana@exemplo.com', taxId: '52998224725', cellphone: '11987654321' });
  });

  it('sem name cai no displayName; sem e-mail no perfil usa o reserva', () => {
    expect(pagadorDoCadastro({ displayName: 'Ana' }, 'ana@exemplo.com')).toMatchObject({
      name: 'Ana',
      email: 'ana@exemplo.com',
    });
  });

  it('CPF ou celular inválido vem vazio', () => {
    expect(pagadorDoCadastro({ cpf: '11111111111', phone: '123' })).toMatchObject({ taxId: '', cellphone: '' });
  });

  it('PIX só leva o cliente completo', () => {
    const completo = pagadorDoCadastro({ name: 'Ana', email: 'a@b.co', cpf: '52998224725', phone: '11987654321' });
    expect(pagadorCompleto(completo)).toBe(completo);
    expect(pagadorCompleto({ ...completo, cellphone: '' })).toBeUndefined();
  });
});
