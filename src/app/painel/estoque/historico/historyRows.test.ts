import { describe, expect, it } from 'vitest';

import { orderStockLog } from '@/lib/inventory/stockHistory';

import { groupHistoryRows, groupTitle, historyTotals, movementSign, type HistoryLine } from './historyRows';

const at = '2026-01-01T10:00:00.000Z';
const line = (type: HistoryLine['type'], quantity: number, reason: string, saleId?: string): HistoryLine => ({
  type,
  quantity,
  reason,
  date: at,
  ...(saleId ? { saleId } : {}),
});

describe('historyTotals', () => {
  it('soma cada tipo gravado no estoque pelo lado certo', () => {
    const movements: HistoryLine[] = [
      line('out', 2, 'Venda presencial (loja física)', 'mov_1'), // balcão (NewSaleSheet)
      line('in', 1, 'Reposição de estoque', 'mov_1'), // mesma tela, reposição
      line('out', 1, 'Venda presencial (loja física)'), // venda rápida do cartão
      line('in', 3, 'Reposição de estoque'), // chegada manual
      line('in', 4, 'Entrada com etiqueta', 'lote-ABC'), // peças etiquetadas
      line('out', 1, 'Brinde', 'saida-1'), // saída bipada
      line('in', 1, 'Desfeito: saída bipada por engano', 'desfeito-X'),
      line('in', 2, 'Estoque inicial (cadastro do produto)'),
      line('in', 1, 'Troca/devolução, pedido #ABCD1234'),
      line('out', 1, 'Contagem geral do estoque'),
      orderStockLog('pedido-123456789', 'online_sale', 2, 0, at),
      orderStockLog('pedido-123456789', 'order_cancel', 2, 0, at),
      line('adjust', 5, 'Auditoria: reserva corrigida de 5 para 0'),
    ];
    expect(historyTotals(movements)).toEqual({ out: 2 + 1 + 1 + 1 + 2, inn: 1 + 3 + 4 + 1 + 2 + 1 + 2 });
  });

  it('correção de reserva da auditoria não conta como entrada nem saída', () => {
    expect(historyTotals([line('adjust', 3, 'Auditoria')])).toEqual({ out: 0, inn: 0 });
  });

  it('bate com o sinal que a lista mostra em cada linha, inclusive nos cartões agrupados', () => {
    const movements = [
      line('in', 4, 'Entrada com etiqueta', 'lote-A'),
      line('in', 2, 'Entrada com etiqueta', 'lote-A'),
      line('out', 2, 'Venda presencial (loja física)', 'saida-B'),
    ];
    let shownOut = 0;
    let shownIn = 0;
    for (const row of groupHistoryRows(movements)) {
      for (const l of row.kind === 'sale' ? row.lines : [row.m]) {
        if (movementSign(l.type) === '−') shownOut += l.quantity;
        if (movementSign(l.type) === '+') shownIn += l.quantity;
      }
    }
    expect(historyTotals(movements)).toEqual({ out: shownOut, inn: shownIn });
    expect(historyTotals(movements)).toEqual({ out: 2, inn: 6 });
  });
});

describe('movementSign', () => {
  it('saída é −, entrada é +, ajuste de reserva é ±', () => {
    expect(movementSign('out')).toBe('−');
    expect(movementSign('in')).toBe('+');
    expect(movementSign('adjust')).toBe('±');
  });
});

describe('groupHistoryRows', () => {
  it('junta as linhas do mesmo saleId e deixa as outras soltas, na ordem', () => {
    const a = line('out', 1, 'Venda presencial (loja física)', 'mov_1');
    const b = line('in', 2, 'Reposição de estoque');
    const c = line('out', 3, 'Venda presencial (loja física)', 'mov_1');
    const rows = groupHistoryRows([a, b, c]);
    expect(rows).toEqual([
      { kind: 'sale', saleId: 'mov_1', date: at, lines: [a, c] },
      { kind: 'single', m: b },
    ]);
  });
});

describe('groupTitle', () => {
  it('venda do balcão ou bipada continua "Venda com N itens"', () => {
    const v = 'Venda presencial (loja física)';
    expect(groupTitle([line('out', 1, v), line('out', 2, v)])).toBe('Venda com 2 itens');
    expect(groupTitle([line('out', 1, v)])).toBe('Venda com 1 item');
  });

  it('entrada com etiqueta não aparece como venda', () => {
    expect(groupTitle([line('in', 4, 'Entrada com etiqueta')])).toBe('Entrada com etiqueta (1 item)');
  });

  it('saída que não é venda usa o motivo', () => {
    expect(groupTitle([line('out', 1, 'Brinde'), line('out', 1, 'Brinde')])).toBe('Brinde (2 itens)');
  });

  it('venda e reposição na mesma confirmação', () => {
    expect(groupTitle([line('out', 1, 'Venda presencial (loja física)'), line('in', 1, 'Reposição de estoque')])).toBe(
      'Venda e reposição com 2 itens',
    );
  });

  it('motivos diferentes do mesmo lado', () => {
    expect(groupTitle([line('in', 1, 'A'), line('in', 1, 'B')])).toBe('Movimentação com 2 itens');
  });
});
