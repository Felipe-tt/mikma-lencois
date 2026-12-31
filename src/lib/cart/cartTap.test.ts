import { describe, expect, it } from 'vitest';

import type { CartItem } from '@/types';

import { addToCartLine, newTapId, tapSaved } from './cartTap';

const line = { productId: 'p3', productName: 'Jogo King', sku: 'p3_v1', unitPrice: 39990 } as Omit<
  CartItem,
  'quantity'
>;
const item = (quantity: number, over: Partial<CartItem> = {}) => ({ ...line, quantity, ...over }) as CartItem;

describe('addToCartLine', () => {
  it('soma à linha do mesmo SKU e cria a linha que não existe', () => {
    expect(addToCartLine(undefined, line, 1, 5, 't1')).toEqual({ added: 1, items: [item(1)] });
    expect(addToCartLine({ items: [item(2)] }, line, 1, 5, 't1')).toEqual({ added: 1, items: [item(3)] });
  });

  it('recado diferente é outra linha', () => {
    const r = addToCartLine({ items: [item(1, { note: 'x' })] }, line, 1, 5, 't1');
    expect(r.items).toEqual([item(1, { note: 'x' }), item(1)]);
  });

  it('para no estoque e, no limite, não grava nada', () => {
    expect(addToCartLine({ items: [item(4)] }, line, 3, 5, 't1')).toEqual({ added: 1, items: [item(5)] });
    expect(addToCartLine({ items: [item(5)] }, line, 1, 5, 't1')).toEqual({ added: 0 });
  });

  it('a transação repetida depois de a gravação entrar não soma de novo', () => {
    // 1ª tentativa: gravou, mas a resposta se perdeu. A repetição lê o que gravou.
    const first = addToCartLine({ items: [] }, line, 1, 5, 't1');
    const saved = { items: first.items, tap: { id: 't1', added: first.added } };
    expect(addToCartLine(saved, line, 1, 5, 't1')).toEqual({ added: 1 });
    // Outro toque soma normalmente.
    expect(addToCartLine(saved, line, 1, 5, 't2')).toEqual({ added: 1, items: [item(2)] });
  });
});

describe('newTapId e tapSaved', () => {
  it('ids diferentes a cada toque', () => {
    expect(newTapId()).toMatch(/^[0-9a-z]{12}$/);
    expect(newTapId()).not.toBe(newTapId());
  });

  it('reconhece só o próprio toque', () => {
    expect(tapSaved({ tap: { id: 'a' } }, 'a')).toBe(true);
    expect(tapSaved({ tap: { id: 'a' } }, 'b')).toBe(false);
    expect(tapSaved({ tap: null }, 'a')).toBe(false);
    expect(tapSaved(undefined, 'a')).toBe(false);
  });
});

describe('"Comprar agora" tocado de novo depois de voltar', () => {
  const line = { productId: 'p1', productName: 'Lençol', sku: 'p1_v1', unitPrice: 100, image: '' } as never;
  const cart = (quantity: number) => ({ items: [{ ...(line as object), quantity }] }) as never;

  it('completa até a quantidade pedida, sem somar outra vez', () => {
    expect(addToCartLine(cart(1), line, 1, 10, 't', true)).toEqual({ added: 0 });
    expect(addToCartLine(cart(1), line, 3, 10, 't', true).items?.[0].quantity).toBe(3);
    expect(addToCartLine(cart(3), line, 1, 10, 't', true)).toEqual({ added: 0 });
    expect(addToCartLine(undefined, line, 1, 10, 't', true).added).toBe(1);
  });
});
