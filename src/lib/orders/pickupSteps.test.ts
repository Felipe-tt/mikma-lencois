import { describe, expect, it } from 'vitest';

import type { Order, OrderStatus } from '@/types';

import { isPickup, isReadyForPickup, statusLabel, stepsForOrder } from './pickupSteps';

const STEPS: Array<{ status: OrderStatus; label: string }> = [
  { status: 'paid', label: 'Pago' },
  { status: 'preparing', label: 'Em preparo' },
  { status: 'shipped', label: 'A caminho' },
  { status: 'delivered', label: 'Entregue' },
];
const order = (carrier: string | null, status: OrderStatus = 'paid') => ({ status, delivery: { carrier } }) as Order;
const labels = (o: Order) => stepsForOrder(STEPS, o).map(s => s.label);

describe('etapas do pedido', () => {
  it('retirada na loja não tem "A caminho" e termina em "Retirado"', () => {
    expect(labels(order('pickup'))).toEqual(['Pago', 'Em preparo', 'Retirado']);
  });

  it('entrega continua com todas as etapas', () => {
    expect(labels(order('correios_pac'))).toEqual(['Pago', 'Em preparo', 'A caminho', 'Entregue']);
    expect(labels(order(null))).toHaveLength(4);
  });

  it('retirada marcada como enviada mantém a etapa em que está', () => {
    expect(labels(order('pickup', 'shipped'))).toContain('A caminho');
  });

  it('a etiqueta da retirada diz "Retirado"', () => {
    const names = { paid: 'Pago', delivered: 'Entregue' };
    expect(statusLabel(names, order('pickup', 'delivered'))).toBe('Retirado');
    expect(statusLabel(names, order('pickup', 'paid'))).toBe('Pago');
    expect(statusLabel(names, order('correios_pac', 'delivered'))).toBe('Entregue');
  });

  it('avisado que está pronto: a etapa e a etiqueta dizem "Pronto para retirar"', () => {
    const ready = { status: 'preparing', delivery: { carrier: 'pickup', readyAt: '2026-12-01T12:00:00Z' } } as Order;
    expect(labels(ready)).toEqual(['Pago', 'Pronto para retirar', 'Retirado']);
    expect(statusLabel({ preparing: 'Separando' }, ready)).toBe('Pronto para retirar');
    expect(isReadyForPickup({ ...ready, status: 'delivered' })).toBe(false);
    expect(isReadyForPickup(order('pickup', 'preparing'))).toBe(false);
  });

  it('reconhece a retirada do pedido antigo', () => {
    expect(isPickup({ selectedShipping: { carrier: 'pickup' } } as unknown as Order)).toBe(true);
    expect(isPickup(order('uber_direct'))).toBe(false);
  });
});
