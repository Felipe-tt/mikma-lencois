import { describe, it, expect } from 'vitest';

import { isSameOrderRequest } from './sameOrder';

const address = {
  cep: '01001-000',
  street: 'Rua A',
  number: '10',
  complement: 'ap 1',
  neighborhood: 'Centro',
  city: 'São Paulo',
  state: 'SP',
};
const items = [
  { sku: 'p1_azul', quantity: 2 },
  { sku: 'p2_v1', quantity: 1, swapSku: 'f1_v1' },
];
const existing = { totalCents: 25000, items, address, selectedShipping: { carrier: 'pac' }, couponCode: 'OFF10' };
const next = { items, address, carrier: 'pac', couponCode: 'OFF10' as string | null, totalCents: 25000 };

describe('isSameOrderRequest', () => {
  it('reaproveita o mesmo pedido (ordem dos itens e CEP com ou sem hífen não importam)', () => {
    expect(
      isSameOrderRequest(existing, { ...next, items: [...items].reverse(), address: { ...address, cep: '01001000' } }),
    ).toBe(true);
  });
  it('não reaproveita com outro item de mesmo preço (outra cor)', () => {
    expect(isSameOrderRequest(existing, { ...next, items: [{ sku: 'p1_rosa', quantity: 2 }, items[1]] })).toBe(false);
  });
  it('não reaproveita com o número da casa corrigido no mesmo CEP', () => {
    expect(isSameOrderRequest(existing, { ...next, address: { ...address, number: '100' } })).toBe(false);
  });
  it('não reaproveita com outro frete, outro cupom ou outro total', () => {
    expect(isSameOrderRequest(existing, { ...next, carrier: 'sedex' })).toBe(false);
    expect(isSameOrderRequest(existing, { ...next, couponCode: null })).toBe(false);
    expect(isSameOrderRequest(existing, { ...next, totalCents: 24900 })).toBe(false);
  });
  it('não reaproveita com a troca de fronha diferente', () => {
    expect(isSameOrderRequest(existing, { ...next, items: [items[0], { ...items[1], swapSku: 'f2_v1' }] })).toBe(false);
  });
});
