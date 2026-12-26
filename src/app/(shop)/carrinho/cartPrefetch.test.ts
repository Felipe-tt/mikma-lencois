import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CartItem } from '@/types';

const preload = vi.fn();
vi.mock('react-dom', () => ({ preload: (...a: unknown[]) => preload(...a) }));
vi.mock('next/image', () => ({
  getImageProps: ({ src }: { src: string }) => ({ props: { src, srcSet: `${src} 96w`, sizes: '96px' } }),
}));

const { cartSkus, prefetchCart, rememberCart, stockFor } = await import('./cartPrefetch');

const item = (sku: string, extra: Partial<CartItem> = {}) =>
  ({ sku, productId: sku.split('_')[0], quantity: 1, image: `/f/${sku}.jpg`, ...extra }) as CartItem;

let store: Record<string, string>;
const fetchMock = vi.fn();

beforeEach(() => {
  store = {};
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => void (store[k] = v),
    removeItem: (k: string) => void delete store[k],
  });
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => ({ ok: true, json: async () => ({ url }) }));
  vi.stubGlobal('fetch', fetchMock);
  preload.mockReset();
  // Sem resposta adiantada sobrando de outro teste.
  void stockFor('limpa', []);
  fetchMock.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('cartPrefetch', () => {
  it('SKUs com a fronha trocada, sem repetir', () => {
    expect(cartSkus([item('p1_v1', { swapSku: 'f1_v1' }), item('p1_v1'), item('p2_v1')])).toEqual([
      'p1_v1',
      'f1_v1',
      'p2_v1',
    ]);
  });

  it('sem lembrança não pede nada', () => {
    prefetchCart('u1');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(preload).not.toHaveBeenCalled();
  });

  it('adianta o estoque e as fotos e reaproveita quando os SKUs batem', async () => {
    rememberCart('u1', [item('p1_v1'), item('p2_v1'), item('p3_v1')]);
    prefetchCart('u1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/stock?skus=p1_v1%2Cp2_v1%2Cp3_v1');
    // Só as duas primeiras fotos; a primeira com prioridade alta.
    expect(preload.mock.calls.map(c => [c[0], c[1].fetchPriority])).toEqual([
      ['/f/p1_v1.jpg', 'high'],
      ['/f/p2_v1.jpg', 'low'],
    ]);
    await stockFor('u1', ['p1_v1', 'p2_v1', 'p3_v1']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Usada uma vez: a próxima mudança do carrinho pede de novo.
    await stockFor('u1', ['p1_v1', 'p2_v1', 'p3_v1']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('carrinho mudou, outra conta ou resposta velha: pede de novo', async () => {
    rememberCart('u1', [item('p1_v1')]);
    prefetchCart('u1');
    await stockFor('u1', ['p1_v1', 'p2_v1']);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    prefetchCart('u1');
    await stockFor('u2', ['p1_v1']);
    expect(fetchMock).toHaveBeenCalledTimes(4);

    vi.useFakeTimers();
    prefetchCart('u1');
    vi.advanceTimersByTime(6000);
    void stockFor('u1', ['p1_v1']);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('lembrança é por conta e some quando o carrinho esvazia', () => {
    rememberCart('u1', [item('p1_v1')]);
    expect(Object.keys(store)).toEqual(['mikma-cart-hint:u1']);
    prefetchCart('u2');
    expect(fetchMock).not.toHaveBeenCalled();
    rememberCart('u1', []);
    expect(store).toEqual({});
  });

  it('lembrança estragada não quebra', () => {
    store['mikma-cart-hint:u1'] = '{nao e json';
    expect(() => prefetchCart('u1')).not.toThrow();
    store['mikma-cart-hint:u1'] = JSON.stringify({ skus: [1, null], images: 'x' });
    prefetchCart('u1');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
