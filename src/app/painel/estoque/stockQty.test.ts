import { describe, expect, it } from 'vitest';

import { freeFromShelf, isBigJump, movedSince, qtyProblem } from './stockQty';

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

describe('movedSince', () => {
  const at = Date.parse('2026-12-31T10:00:00Z');
  const m = (type: string, quantity: number, reason: string, date: string, source?: string) => ({
    type,
    quantity,
    reason,
    date: `2026-12-31T${date}:00Z`,
    ...(source ? { source } : {}),
  });

  it('conta só a peça que andou na loja depois da contagem', () => {
    const history = [
      m('out', 4, 'Venda presencial (loja física)', '09:50'),
      m('out', 1, 'Venda presencial (loja física)', '10:05'),
      m('in', 3, 'Reposição de estoque', '10:06'),
      m('in', 1, 'Desfeito: Venda presencial (loja física)', '10:07'),
      m('out', 2, 'Venda online', '10:08', 'order'),
      m('in', 9, 'Contagem geral do estoque', '10:09'),
      m('out', 5, 'Correção manual de contagem', '10:10'),
    ];
    expect(movedSince(history, at)).toBe(3);
    expect(movedSince(undefined, at)).toBe(0);
  });
});
