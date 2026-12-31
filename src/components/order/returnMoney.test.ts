import { describe, expect, it } from 'vitest';

import { returnMoneyText } from './returnMoney';

const base = { type: 'devolucao' as const, status: 'aprovada' };

describe('returnMoneyText', () => {
  it('devolução a caminho: diz quando e como o dinheiro volta', () => {
    expect(returnMoneyText(base, { card: false, arrived: false })).toMatch(/^Quando as peças chegarem/);
    expect(returnMoneyText(base, { card: false, arrived: true })).toMatch(/^Conferidas as peças/);
    expect(returnMoneyText({ ...base, status: 'concluida' }, { card: false, arrived: true })).toMatch(
      /dinheiro está a caminho/,
    );
  });

  it('estorno feito: valor e dia; no cartão, avisa da fatura', () => {
    const t = {
      ...base,
      status: 'concluida',
      estorno: { status: 'feito' as const, cents: 15990, at: '2026-01-09T15:00:00Z' },
    };
    expect(returnMoneyText(t, { card: false, arrived: true })).toBe('Devolvemos R$\u00a0159,90 em 09/01.');
    expect(returnMoneyText(t, { card: true, arrived: true })).toContain('fatura seguinte');
    // Parte de um pedido no cartão volta por PIX: não aparece na fatura.
    const via = (v: string) =>
      returnMoneyText({ ...t, estorno: { ...t.estorno, via: v } }, { card: true, arrived: true });
    expect(via('pix')).toContain('chave CPF');
    expect(via('pix')).not.toContain('fatura');
    expect(via('fora')).not.toContain('fatura');
  });

  it('estorno em andamento, e troca com sobra devolvida', () => {
    const e = { status: 'processando' as const, cents: 2000 };
    expect(returnMoneyText({ ...base, estorno: e }, { card: false, arrived: true })).toBe(
      'Estamos devolvendo R$\u00a020,00.',
    );
    expect(returnMoneyText({ type: 'troca', status: 'aprovada' }, { card: false, arrived: false })).toBeNull();
    expect(returnMoneyText({ ...base, status: 'recusada' }, { card: false, arrived: false })).toBeNull();
  });
});
