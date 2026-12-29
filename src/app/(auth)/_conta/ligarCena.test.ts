import { expect, it } from 'vitest';

import { sentido } from './ligarCena';

it('a folha vai para a frente, volta no Voltar e não vira ao conferir um link', () => {
  expect(sentido('email', 'senha')).toBe(1);
  expect(sentido('senha', 'nome')).toBe(1);
  expect(sentido('senha', 'email')).toBe(-1);
  expect(sentido('esqueci', 'senha')).toBe(-1);
  expect(sentido('criar-senha', 'fim')).toBe(1);
  expect(sentido('ask', 'ok')).toBe(1);
  expect(sentido('conferindo', 'ok')).toBe(0);
});
