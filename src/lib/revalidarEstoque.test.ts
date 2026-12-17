import { beforeEach, describe, expect, it, vi } from 'vitest';

const revalidateTag = vi.fn();
vi.mock('next/cache', () => ({ revalidateTag: (...a: unknown[]) => revalidateTag(...a) }));

const { revalidarEstoque, revalidarEstoqueDoPedido } = await import('./revalidarEstoque');

const tags = () => revalidateTag.mock.calls.map(c => c[0]);

describe('revalidarEstoque', () => {
  beforeEach(() => revalidateTag.mockReset());

  it('limpa a tag de cada produto uma vez, expirando na hora', () => {
    revalidarEstoque(['a1', 'b2', 'a1']);
    expect(tags()).toEqual(['produto-a1', 'produto-b2']);
    expect(revalidateTag).toHaveBeenCalledWith('produto-a1', { expire: 0 });
  });

  it('ignora id vazio, ausente ou com caractere estranho', () => {
    revalidarEstoque(['', undefined, null, '../x', 'ok_1']);
    expect(tags()).toEqual(['produto-ok_1']);
  });

  it('não lança quando o Next recusa (fora de rota) e segue para os outros', () => {
    revalidateTag.mockImplementationOnce(() => { throw new Error('static generation store missing'); });
    expect(() => revalidarEstoque(['a', 'b'])).not.toThrow();
    expect(tags()).toEqual(['produto-a', 'produto-b']);
  });
});

describe('revalidarEstoqueDoPedido', () => {
  beforeEach(() => revalidateTag.mockReset());

  it('inclui a fronha trocada do Jogo de Cama', () => {
    revalidarEstoqueDoPedido([
      { productId: 'jogo', sku: 'jogo_1', quantity: 1, swapSku: 'fronha_2', swapQtyPerUnit: 2 },
      { productId: 'lencol', sku: 'lencol_3', quantity: 1 },
    ]);
    expect(tags()).toEqual(['produto-jogo', 'produto-fronha', 'produto-lencol']);
  });

  it('pedido sem itens ou malformado não faz nada nem lança', () => {
    expect(() => revalidarEstoqueDoPedido(undefined)).not.toThrow();
    expect(() => revalidarEstoqueDoPedido({ nope: 1 })).not.toThrow();
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});
