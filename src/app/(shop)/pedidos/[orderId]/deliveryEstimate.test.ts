import { describe, expect, it } from 'vitest';

import type { Order } from '@/types';

import { deliveryEstimate } from './deliveryEstimate';

type O = Parameters<typeof deliveryEstimate>[0];
const order = (over: Omit<Partial<O>, 'delivery'> & { delivery?: Partial<Order['delivery']> }): O =>
  ({
    status: 'paid',
    createdAt: '2026-01-05T13:00:00.000Z',
    payment: { method: 'pix', txId: 't', paidAt: '2026-01-05T13:00:00.000Z' },
    ...over,
    delivery: { carrier: 'correios_pac', estimatedDays: 5, ...over.delivery },
  }) as O;
const at = (iso: string) => new Date(iso).getTime();

describe('deliveryEstimate', () => {
  it('pago: prazo cheio desde o pagamento, em dias úteis', () => {
    // Segunda 05/01 + 5 dias úteis = segunda 12/01.
    expect(deliveryEstimate(order({}), at('2026-01-06T12:00:00Z'))).toEqual({
      label: expect.stringContaining('12/01'),
      late: false,
    });
  });

  it('aceita o Timestamp do Firestore, como o pedido chega na tela', () => {
    const ts = (iso: string) => ({ seconds: at(iso) / 1000, nanoseconds: 0 }) as unknown as string;
    const paid = order({
      payment: { method: 'pix', txId: 't', paidAt: ts('2026-01-05T13:00:00Z') } as Order['payment'],
    });
    expect(deliveryEstimate(paid, at('2026-01-06T12:00:00Z'))?.label).toContain('12/01');
    const sent = order({ status: 'shipped', delivery: { transitDays: 2, dispatchedAt: ts('2026-01-08T15:00:00Z') } });
    expect(deliveryEstimate(sent, at('2026-01-14T12:00:00Z'))).toEqual({
      label: expect.stringContaining('12/01'),
      late: true,
    });
  });

  it('despachado: só o transporte, desde o despacho', () => {
    const o = order({
      status: 'shipped',
      delivery: { transitDays: 2, dispatchedAt: '2026-01-08T15:00:00.000Z' },
    });
    // Quinta 08/01 + 2 dias úteis = segunda 12/01.
    expect(deliveryEstimate(o, at('2026-01-09T12:00:00Z'))?.label).toContain('12/01');
  });

  it('atrasado só depois do dia previsto, no calendário de Brasília', () => {
    // 12/01 às 23h30 em Brasília ainda é o dia previsto.
    expect(deliveryEstimate(order({}), at('2026-01-13T02:30:00Z'))?.late).toBe(false);
    expect(deliveryEstimate(order({}), at('2026-01-13T03:30:00Z'))?.late).toBe(true);
  });

  it('sem previsão em dias: retirada, Uber, entregue, sem prazo', () => {
    const now = at('2026-01-06T12:00:00Z');
    expect(deliveryEstimate(order({ delivery: { carrier: 'pickup' } }), now)).toBeNull();
    expect(deliveryEstimate(order({ delivery: { carrier: 'uber_direct' } }), now)).toBeNull();
    expect(deliveryEstimate(order({ status: 'delivered' }), now)).toBeNull();
    expect(deliveryEstimate(order({ delivery: { estimatedDays: undefined } }), now)).toBeNull();
    // Despachado sem data de despacho: não inventa.
    expect(deliveryEstimate(order({ status: 'shipped' }), now)).toBeNull();
  });
});
