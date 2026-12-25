import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/revalidarEstoque', () => ({ revalidarEstoque: vi.fn() }));

const { reads, resetDb, seed } = await import('@/app/api/__tests__/fakeFirestore');
const { conferirInventario } = await import('./pecas.server');

const peca = (codigo: string, status: string, orderId?: string) =>
  seed(`pecas/${codigo}`, {
    codigo,
    sku: 'p1_v1',
    productId: 'p1',
    produto: 'Jogo',
    variacao: 'Casal',
    status,
    entrada: { em: '2026-01-01T00:00:00.000Z', por: 'Ana', lote: 'L', existente: false },
    ...(orderId ? { pedido: { orderId, em: '2026-01-02T00:00:00.000Z', por: 'Ana' } } : {}),
  });

describe('conferirInventario: peças de pedidos pagos na prateleira', () => {
  beforeEach(() => {
    resetDb();
    seed('products/p1', { name: 'Jogo' });
    seed('inventory/p1_v1', { productId: 'p1', quantity: 1, variant: { size: 'casal' } });
    // Pedido pago ainda na loja com 2 peças, uma já bipada no pacote.
    seed('orders/aberto', { status: 'paid', items: [{ productId: 'p1', sku: 'p1_v1', quantity: 2 }] });
    peca('BIPADA01', 'pedido', 'aberto');
  });

  it('conta só as peças dos pedidos abertos, sem ler as de pedidos já enviados', async () => {
    // Vendas antigas: as peças ficam com status 'pedido' depois do envio.
    for (let i = 0; i < 40; i++) {
      seed(`orders/velho${i}`, { status: 'delivered', items: [{ productId: 'p1', sku: 'p1_v1', quantity: 1 }] });
      peca(`VELHA${String(i).padStart(3, '0')}`, 'pedido', `velho${i}`);
    }
    const r = await conferirInventario([], null);
    // 1 no estoque + 1 paga ainda sem bipar.
    expect(r.semEtiqueta).toEqual([expect.objectContaining({ sku: 'p1_v1', quantidade: 2 })]);
    // Estoque, pedido aberto, a peça dele e o produto: nada das 40 vendas antigas.
    expect(reads.docs).toBeLessThan(10);
  });

  it('peça devolvida ao estoque não desconta do pedido', async () => {
    seed('pecas/BIPADA01', {
      codigo: 'BIPADA01',
      sku: 'p1_v1',
      productId: 'p1',
      produto: 'Jogo',
      variacao: 'Casal',
      status: 'estoque',
      entrada: { em: '2026-01-01T00:00:00.000Z', por: 'Ana', lote: 'L', existente: false },
    });
    const r = await conferirInventario(['BIPADA01'], null);
    // 1 no estoque + 2 pagas, menos a etiquetada no estoque.
    expect(r.semEtiqueta).toEqual([expect.objectContaining({ quantidade: 2 })]);
  });
});
