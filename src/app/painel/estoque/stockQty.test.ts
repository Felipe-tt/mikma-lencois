import { describe, expect, it } from 'vitest';

import { freeFromShelf, isBigJump, qtyProblem } from './stockQty';

describe('número do formulário do estoque', () => {
  it('campo vazio não vira zero', () => {
    expect(qtyProblem('', 'correcao')).toBe('Digite quantas peças tem agora.');
    expect(qtyProblem('  ', 'venda')).toBe('Digite quantas peças.');
  });

  it('peça vendida que ainda está na prateleira não volta para a venda', () => {
    expect(freeFromShelf(5, 2)).toBe(3);
    expect(freeFromShelf(5)).toBe(5);
    expect(freeFromShelf(1, 2)).toBe(0);
  });

  it('zero só vale na correção', () => {
    expect(qtyProblem('0', 'correcao')).toBeNull();
    expect(qtyProblem('0', 'entrada')).toBe('Digite pelo menos 1.');
    expect(qtyProblem('0', 'perda')).toBe('Digite pelo menos 1.');
  });

  it('recusa vírgula e sinal', () => {
    expect(qtyProblem('1,5', 'venda')).toBe('Use só números inteiros, sem vírgula.');
    expect(qtyProblem('-3', 'correcao')).toBe('Use só números inteiros, sem vírgula.');
    expect(qtyProblem('12', 'venda')).toBeNull();
  });

  it('pede conferência num número grande', () => {
    expect(isBigJump('entrada', 100, 5)).toBe(true);
    expect(isBigJump('venda', 10, 50)).toBe(false);
    // Na correção conta a diferença: 48 para 50 é normal, 5 para 50 não.
    expect(isBigJump('correcao', 50, 48)).toBe(false);
    expect(isBigJump('correcao', 50, 5)).toBe(true);
    expect(isBigJump('correcao', 0, 30)).toBe(true);
  });
});
