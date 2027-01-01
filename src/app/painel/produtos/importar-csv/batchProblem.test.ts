import { describe, expect, it } from 'vitest';

import { batchProblem } from './batchProblem';

const row = { name: 'Lençol casal', pieceCount: 3, weightKg: 1.2, priceBRL: 199.9 };

describe('planilha antes de salvar', () => {
  it('linhas boas ou com campos vazios passam', () => {
    expect(batchProblem([row, { ...row, pieceCount: null, weightKg: NaN, priceBRL: null }])).toBeNull();
  });
  it('diz o produto e o campo com problema', () => {
    expect(batchProblem([row, { ...row, name: 'Fronha', pieceCount: 25 }])).toBe('Fronha: Peças vai de 1 a 20.');
    expect(batchProblem([{ ...row, pieceCount: 0 }])).toContain('Peças');
    expect(batchProblem([{ ...row, weightKg: 300 }])).toContain('Peso');
    expect(batchProblem([{ ...row, description: 'a'.repeat(2001) }])).toContain('Descrição');
  });
  it('linhas demais', () => {
    expect(batchProblem(Array.from({ length: 501 }, () => row))).toContain('501 linhas');
  });
});
