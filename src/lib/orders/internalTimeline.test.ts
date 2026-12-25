import { describe, expect, it } from 'vitest';

import { customerTimeline } from './customerTimeline';
import { mergeTimeline, splitTimeline } from './internalTimeline';

const at = (m: number) => `2026-12-17T10:${String(m).padStart(2, '0')}:00.000Z`;

// Notas reais gravadas pelas rotas (as de operação têm nome, custo, txId).
const ENTRIES = [
  { status: 'created', at: at(0), note: 'Pedido criado' },
  { status: 'payment_initiated', at: at(0), note: 'Cartão no site (3x)' },
  { status: 'payment_initiated', at: at(1), note: 'Cartão salvo VISA final 1234 (1x)' },
  {
    status: 'paid',
    at: at(2),
    note: 'Pago manualmente por fora · Dinheiro na retirada · ATENÇÃO: txId do evento difere do registrado (abcd1234)',
  },
  { status: 'paid', at: at(3), note: 'Pedido conferido pela equipe: envio liberado' },
  {
    status: 'shipped',
    at: at(4),
    note: 'Despachado via Uber Direct · status: pending · ATENÇÃO: custo R$ 26,00 acima do cotado no checkout (R$ 15,00)',
  },
  { status: 'shipped', at: at(5), note: 'Entregador a caminho do cliente' },
  { status: 'preparing', at: at(6), note: 'Entrega Uber Direct cancelada' },
  { status: 'delivery_cancelled', at: at(7), note: 'Entrega cancelada por Maria · Motivo: endereço errado' },
  { status: 'cancelled', at: at(8), note: 'Produto em falta, pedimos desculpas' },
  {
    status: 'cancelled',
    at: at(8),
    note: 'O pacote já estava com a transportadora: as peças voltam ao estoque quando ele chegar de volta na loja.',
  },
  { status: 'cancelled', at: at(9), note: 'Estorno de R$ 99,00 feito pela AbacatePay por Maria' },
  { status: 'delivered', at: at(10), note: 'Confirmado pelo cliente' },
  { status: 'delivered', at: at(11) },
  { status: 'delivered', at: at(12), note: 'toString' },
];

describe('separarTimeline', () => {
  const { pedido, interno } = splitTimeline(ENTRIES);

  it('o cliente vê exatamente o mesmo histórico com a parte do pedido', () => {
    expect(customerTimeline(pedido)).toEqual(customerTimeline(ENTRIES));
    for (const e of ENTRIES) expect(customerTimeline(splitTimeline([e]).pedido)).toEqual(customerTimeline([e]));
  });

  it('nada de nome da equipe, custo, txId ou AbacatePay no pedido', () => {
    const json = JSON.stringify(pedido);
    for (const s of ['Maria', 'R$', 'txId', 'AbacatePay', 'ATENÇÃO', 'VISA', 'endereço errado', 'conferido']) {
      expect(json).not.toContain(s);
    }
    expect(pedido).toContainEqual({ status: 'cancelled', at: at(9), note: 'Estorno' });
    expect(pedido).toContainEqual({ status: 'cancelled', at: at(8), note: 'Produto em falta, pedimos desculpas' });
  });

  it('evento sem nada a esconder não se repete na parte da equipe', () => {
    expect(interno).not.toContainEqual(ENTRIES[0]);
    expect(interno).not.toContainEqual(ENTRIES[13]);
    expect(interno).toContainEqual(ENTRIES[5]);
  });
});

describe('juntarTimeline', () => {
  it('painel vê todos os eventos completos, na ordem, uma vez cada', () => {
    const { pedido, interno } = splitTimeline(ENTRIES);
    expect(mergeTimeline(pedido, interno)).toEqual(ENTRIES);
  });

  it('pedido antigo (tudo no pedido, nada na equipe) continua igual', () => {
    expect(mergeTimeline(ENTRIES, undefined)).toEqual(ENTRIES);
  });

  it('antigo e novo misturados: eventos de antes ficam, os novos trocam o resumo pelo completo', () => {
    const legacy = ENTRIES.slice(0, 4);
    const fresh = splitTimeline(ENTRIES.slice(4));
    expect(mergeTimeline([...legacy, ...fresh.pedido], fresh.interno)).toEqual(ENTRIES);
  });
});
