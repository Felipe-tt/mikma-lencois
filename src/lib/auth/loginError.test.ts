import { describe, expect, it } from 'vitest';

import { loginError } from './loginError';

describe('loginError', () => {
  it('senha errada (site ou Firebase) aponta a senha', () => {
    for (const m of ['E-mail ou senha incorretos.', 'Firebase: Error (auth/invalid-credential).']) {
      expect(loginError(new Error(m))).toEqual({
        message: 'E-mail ou senha incorretos. Confira e tente de novo.',
        field: 'password',
      });
    }
  });

  it('e-mail inválido aponta o e-mail', () => {
    expect(loginError(new Error('Firebase: Error (auth/invalid-email).')).field).toBe('email');
  });

  it('código do Firebase sem tradução não aparece cru', () => {
    expect(loginError(new Error('Firebase: Error (auth/internal-error).'))).toEqual({
      message: 'Não foi possível entrar. Tente de novo.',
      field: '',
    });
    expect(loginError('x').message).toBe('Não foi possível entrar. Tente de novo.');
  });

  it('mensagem do site passa como veio', () => {
    expect(loginError(new Error('Muitas tentativas. Aguarde 5 minutos.'))).toEqual({
      message: 'Muitas tentativas. Aguarde 5 minutos.',
      field: '',
    });
    expect(loginError(new Error('Por segurança, esta conta está travada. Fale com a gente para liberar.')).field).toBe(
      '',
    );
  });
});
