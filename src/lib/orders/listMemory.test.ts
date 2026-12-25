import { afterEach, describe, expect, it } from 'vitest';

import { forgetOrdersList, markOrderDetail, peekOrdersList, rememberOrdersList } from './listMemory';

const m = { uid: 'u1', orders: [], pageSize: 40, y: 900 };

describe('listMemory', () => {
  afterEach(() => {
    forgetOrdersList();
    markOrderDetail(false);
  });

  it('volta do pedido: devolve a lista guardada', () => {
    rememberOrdersList(m);
    markOrderDetail(true);
    expect(peekOrdersList('u1')).toBe(m);
    markOrderDetail(false);
    expect(peekOrdersList('u1')).toBe(m);
  });

  it('chegando por outro caminho, depois de um tempo, abre do começo', () => {
    rememberOrdersList(m);
    markOrderDetail(true);
    markOrderDetail(false);
    expect(peekOrdersList('u1', Date.now() + 5000)).toBeNull();
  });

  it('outra conta não vê a lista', () => {
    rememberOrdersList(m);
    markOrderDetail(true);
    expect(peekOrdersList('u2')).toBeNull();
    expect(peekOrdersList(undefined)).toBeNull();
  });
});
