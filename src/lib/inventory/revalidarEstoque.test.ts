import { beforeEach, describe, expect, it, vi } from 'vitest';

const revalidateTag = vi.fn();
vi.mock('next/cache', () => ({ revalidateTag: (...a: unknown[]) => revalidateTag(...a) }));
const after = vi.fn();
vi.mock('next/server', () => ({ after: (...a: unknown[]) => after(...a) }));

interface Variante {
  sku: string;
  inStock: boolean;
}
let catalogo: Array<{ id: string; variants: Variante[] }> = [];
let banco: Record<string, { quantity?: number; reserved?: number }> = {};
const getAll = vi.fn();
vi.mock('@/lib/catalog/agentCatalog', () => ({
  getAgentCatalog: async () => catalogo,
  availableFromDoc: (d: { get(f: string): unknown }) =>
    ((d.get('quantity') as number) ?? 0) - ((d.get('reserved') as number) ?? 0),
  isInStock: (n: number) => n >= 1,
  VITRINE_ESTOQUE_TAG: 'vitrine-estoque',
}));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: () => ({ doc: (id: string) => ({ id }) }),
    getAll: (...a: unknown[]) => getAll(...a),
  },
}));
getAll.mockImplementation(async (...refs: unknown[]) =>
  refs
    .filter((r): r is { id: string } => typeof r === 'object' && r !== null && 'id' in r)
    .map(({ id }) => ({
      id,
      exists: id in banco,
      get: (f: string) => (banco[id] as Record<string, number> | undefined)?.[f],
    })),
);

const { revalidarEstoque, revalidarEstoqueDoPedido, conferirVitrine } = await import('./revalidarEstoque');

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
    revalidateTag.mockImplementationOnce(() => {
      throw new Error('static generation store missing');
    });
    after.mockImplementationOnce(() => {
      throw new Error('after fora de rota');
    });
    expect(() => revalidarEstoque(['a', 'b'])).not.toThrow();
    expect(tags()).toEqual(['produto-a', 'produto-b']);
  });

  it('agenda a conferência da vitrine depois da resposta, só com ids válidos', () => {
    after.mockReset();
    revalidarEstoque(['', '../x']);
    expect(after).not.toHaveBeenCalled();
    revalidarEstoque(['a1']);
    expect(after).toHaveBeenCalledTimes(1);
  });
});

describe('conferirVitrine', () => {
  beforeEach(() => {
    revalidateTag.mockReset();
    catalogo = [
      {
        id: 'p1',
        variants: [
          { sku: 'p1_a', inStock: true },
          { sku: 'p1_b', inStock: false },
        ],
      },
      { id: 'p2', variants: [{ sku: 'p2_a', inStock: true }] },
    ];
    banco = { p1_a: { quantity: 5, reserved: 1 }, p2_a: { quantity: 1 } };
  });

  it('venda que não zera não limpa a vitrine', async () => {
    expect(await conferirVitrine(['p1'])).toBe(false);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it('variação que esgotou (reserva ou venda) limpa a vitrine', async () => {
    banco.p1_a = { quantity: 5, reserved: 5 };
    expect(await conferirVitrine(['p1'])).toBe(true);
    expect(revalidateTag).toHaveBeenCalledWith('vitrine-estoque', { expire: 0 });
  });

  it('variação que voltou ao estoque limpa a vitrine', async () => {
    banco.p1_b = { quantity: 2 };
    expect(await conferirVitrine(['p1'])).toBe(true);
  });

  it('meio par de fronha não conta como em estoque', async () => {
    banco.p1_b = { quantity: 0.5 };
    expect(await conferirVitrine(['p1'])).toBe(false);
  });

  it('só olha os produtos que mudaram', async () => {
    banco.p2_a = { quantity: 0 };
    expect(await conferirVitrine(['p1'])).toBe(false);
    expect(await conferirVitrine(['p2'])).toBe(true);
  });

  it('produto fora do catálogo (inativo) não lê o banco', async () => {
    getAll.mockClear();
    expect(await conferirVitrine(['zz'])).toBe(false);
    expect(getAll).not.toHaveBeenCalled();
  });

  it('o callback agendado roda a conferência', async () => {
    after.mockReset();
    banco.p2_a = { quantity: 0 };
    revalidarEstoque(['p2']);
    await (after.mock.calls[0][0] as () => Promise<unknown>)();
    expect(tags()).toEqual(['produto-p2', 'vitrine-estoque']);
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
