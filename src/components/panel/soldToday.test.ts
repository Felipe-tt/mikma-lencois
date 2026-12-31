import { describe, expect, it } from 'vitest';

import { soldToday } from './soldToday';

const now = new Date('2026-12-26T15:00:00');
const at = (h: number) => new Date(`2026-12-26T${String(h).padStart(2, '0')}:00:00`).toISOString();
const log = (type: 'in' | 'out', quantity: number, reason: string, date = at(10)) => ({ type, quantity, reason, date });

describe('peças vendidas hoje', () => {
  it('soma as vendas do dia', () => {
    expect(
      soldToday(
        [[log('out', 2, 'Venda presencial (loja física)')], [log('out', 1, 'Pedido #AB12'), log('out', 1, 'cliente')]],
        now,
      ),
    ).toBe(4);
  });

  it('venda desfeita sai da conta', () => {
    const h = [
      log('out', 3, 'Venda presencial (loja física)'),
      log('in', 3, 'Desfeito: Venda presencial (loja física)', at(11)),
    ];
    expect(soldToday([h], now)).toBe(0);
  });

  it('contagem, correção, defeito e perda não são venda', () => {
    const h = [
      log('out', 4, 'Contagem geral do estoque'),
      log('out', 1, 'Correção manual de contagem'),
      log('out', 1, 'Peça com defeito'),
      log('out', 2, 'Estragou ou sumiu: manchou'),
      log('out', 1, 'Desfeito: Reposição de estoque'),
    ];
    expect(soldToday([h], now)).toBe(0);
  });

  it('correção com anotação não vira venda', () => {
    expect(soldToday([[log('out', 2, 'Correção manual de contagem: contei na terça')]], now)).toBe(0);
  });

  it('venda com anotação própria também sai da conta quando é desfeita', () => {
    const h = [
      log('out', 2, 'Venda presencial (loja física): cliente do bairro'),
      log('in', 2, 'Desfeito: Venda presencial (loja física): cliente do bairro', at(11)),
      log('out', 1, 'cliente do bairro'),
      log('in', 1, 'Desfeito: cliente do bairro', at(11)),
    ];
    expect(soldToday([h], now)).toBe(0);
  });

  it('desfazer uma perda ou uma correção não tira venda da conta', () => {
    const h = [
      log('out', 3, 'Venda presencial (loja física)'),
      log('out', 1, 'Estragou ou sumiu: manchou'),
      log('in', 1, 'Desfeito: Estragou ou sumiu: manchou', at(11)),
    ];
    expect(soldToday([h], now)).toBe(3);
  });

  it('ontem não conta', () => {
    expect(soldToday([[log('out', 5, 'Venda presencial (loja física)', '2026-12-25T10:00:00')]], now)).toBe(0);
  });
});
