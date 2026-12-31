import { describe, expect, it } from 'vitest';

import { addressForCep, cepNote } from './addressForCep';

const saved = {
  cep: '89010-000',
  street: 'Rua XV de Novembro',
  number: '100',
  complement: 'Apto 2',
  neighborhood: 'Centro',
  city: 'Blumenau',
  state: 'SC',
};
const paulista = { street: 'Avenida Paulista', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP' };
const empty = { street: '', number: '', complement: '', neighborhood: '', city: '', state: '' };

describe('endereço depois de trocar o CEP', () => {
  it('rua nova não fica com o número da casa antiga', () => {
    const next = { cep: '01310-100', ...paulista, number: '', complement: '' };
    expect(addressForCep({ ...saved, cep: '01310-100' }, paulista, true)).toEqual(next);
  });

  it('mesma rua em outro CEP mantém o número', () => {
    const answer = { street: saved.street, neighborhood: 'Centro', city: 'Blumenau', state: 'SC' };
    expect(addressForCep(saved, answer, true).number).toBe('100');
  });

  it('CEP que não existe ou sem resposta não deixa o endereço antigo', () => {
    for (const answer of ['miss', 'offline'] as const) {
      expect(addressForCep({ ...saved, cep: '99999-999' }, answer, true)).toEqual({ cep: '99999-999', ...empty });
    }
  });

  it('primeiro CEP: o que a pessoa já digitou fica', () => {
    const typed = { ...saved, city: '', state: '' };
    expect(addressForCep(typed, 'offline', false)).toEqual(typed);
    const city = { street: '', neighborhood: '', city: 'São Paulo', state: 'SP' };
    expect(addressForCep(typed, city, false)).toEqual({ ...typed, city: 'São Paulo', state: 'SP' });
  });

  it('CEP da cidade toda: some a rua antiga e a tela pede a nova', () => {
    const answer = { street: '', neighborhood: '', city: 'Pomerode', state: 'SC' };
    expect(addressForCep(saved, answer, true)).toEqual({ ...saved, ...empty, city: 'Pomerode', state: 'SC' });
    expect(cepNote(answer)).toBe('cidade');
    expect(cepNote(paulista)).toBeNull();
    expect(cepNote('miss')).toBe('miss');
  });
});
