import { describe, it, expect } from 'vitest';

import { sanitizeSwaps, getPillowcaseCount, type ProductLookup } from './pillowcaseSwap';

const queenSet: ProductLookup = {
  id: 'jogoQ',
  name: 'Jogo de Cama Queen 3 Peças',
  active: true,
  category: 'Jogos de cama',
  fronhaCount: 2,
};
const singleSet: ProductLookup = {
  id: 'jogoS',
  name: 'Jogo Solteiro 2 Peças',
  active: true,
  category: 'Jogos de cama',
  fronhaCount: 1,
};
const legacySingleSet: ProductLookup = {
  id: 'jogoLS',
  name: 'Jogo Solteiro Antigo',
  active: true,
  category: 'Jogos de cama',
  variantSize: 'solteiro',
}; // sem fronhaCount, produto legado
const legacyQueenSet: ProductLookup = {
  id: 'jogoLQ',
  name: 'Jogo Queen Antigo',
  active: true,
  category: 'Jogos de cama',
  variantSize: 'queen',
}; // sem fronhaCount, produto legado
const activePillowcase: ProductLookup = {
  id: 'fronhaX',
  name: 'Fronha Floral Rosa',
  active: true,
  category: 'Fronhas',
};
const notPillowcase: ProductLookup = {
  id: 'travesseiro1',
  name: 'Travesseiro',
  active: true,
  category: 'Travesseiros',
};

function productMap(...items: ProductLookup[]): Map<string, ProductLookup> {
  return new Map(items.map(p => [p.id, p]));
}

describe('getFronhaCount', () => {
  it('usa fronhaCount explícito quando definido', () => {
    expect(getPillowcaseCount({ fronhaCount: 1 })).toBe(1);
    expect(getPillowcaseCount({ fronhaCount: 2 })).toBe(2);
    expect(getPillowcaseCount({ fronhaCount: 4 })).toBe(4);
  });

  it('CRÍTICO: sem fronhaCount, infere 1 pra solteiro (não 2 — erro que já cometemos)', () => {
    expect(getPillowcaseCount({ variantSize: 'solteiro' })).toBe(1);
  });

  it('sem fronhaCount, infere 1 pra berço', () => {
    expect(getPillowcaseCount({ variantSize: 'berco' })).toBe(1);
  });

  it('sem fronhaCount, infere 2 pra casal/queen/king/unico', () => {
    expect(getPillowcaseCount({ variantSize: 'queen' })).toBe(2);
    expect(getPillowcaseCount({ variantSize: 'casal' })).toBe(2);
    expect(getPillowcaseCount({ variantSize: 'king' })).toBe(2);
    expect(getPillowcaseCount({ variantSize: 'unico' })).toBe(2);
  });

  it('sem fronhaCount nem variantSize, padrão é 2', () => {
    expect(getPillowcaseCount({})).toBe(2);
  });

  it('fronhaCount zero ou negativo (dado inválido) cai pro fallback por tamanho', () => {
    expect(getPillowcaseCount({ fronhaCount: 0, variantSize: 'solteiro' })).toBe(1);
    expect(getPillowcaseCount({ fronhaCount: -1, variantSize: 'queen' })).toBe(2);
  });
});

describe('sanitizeSwaps', () => {
  it('CRÍTICO: a quantidade da troca é sempre a do servidor, em pares (solteiro meio par)', () => {
    // O cliente pode mandar qualquer número: o servidor ignora e põe o certo.
    for (const sentCount of [2, 1, 99, undefined]) {
      const result = sanitizeSwaps(
        [{ productId: 'jogoS', sku: 'jogoS_v1', quantity: 1, swapSku: 'fronhaX_v1', swapQtyPerUnit: sentCount }],
        productMap(singleSet, activePillowcase),
      );
      expect(result[0].swapSku).toBe('fronhaX_v1');
      expect(result[0].swapQtyPerUnit).toBe(0.5);
    }
  });

  it('jogo queen (2 fronhas) usa 1 par da fronha avulsa', () => {
    const result = sanitizeSwaps(
      [{ productId: 'jogoQ', sku: 'jogoQ_v1', quantity: 1, swapSku: 'fronhaX_v1', swapQtyPerUnit: 2 }],
      productMap(queenSet, activePillowcase),
    );
    expect(result[0].swapSku).toBe('fronhaX_v1');
    expect(result[0].swapQtyPerUnit).toBe(1);
  });

  it('produto legado (sem fronhaCount) solteiro: infere 1 pela variante', () => {
    const items = [
      {
        productId: 'jogoLS',
        sku: 'jogoLS_v1',
        quantity: 1,
        swapSku: 'fronhaX_v1',
        swapQtyPerUnit: 1,
      },
    ];
    const result = sanitizeSwaps(items, productMap(legacySingleSet, activePillowcase));
    expect(result[0].swapSku).toBe('fronhaX_v1');
  });

  it('produto legado (sem fronhaCount) queen: infere 2 pela variante', () => {
    const items = [
      {
        productId: 'jogoLQ',
        sku: 'jogoLQ_v1',
        quantity: 1,
        swapSku: 'fronhaX_v1',
        swapQtyPerUnit: 2,
      },
    ];
    const result = sanitizeSwaps(items, productMap(legacyQueenSet, activePillowcase));
    expect(result[0].swapSku).toBe('fronhaX_v1');
  });

  it('swap válido é mantido, note sempre regenerada pelo servidor', () => {
    const items = [
      {
        productId: 'jogoQ',
        sku: 'jogoQ_v1',
        quantity: 1,
        note: 'texto qualquer do cliente',
        swapSku: 'fronhaX_v1',
        swapQtyPerUnit: 2,
      },
    ];
    const result = sanitizeSwaps(items, productMap(queenSet, activePillowcase));
    expect(result[0].note).toBe('Fronha trocada: Fronhas Floral Rosa');
  });

  it('CRÍTICO: note enviado sem nenhum swapSku é removido', () => {
    const items: Array<{
      productId: string;
      sku: string;
      quantity: number;
      note?: string;
      swapSku?: string;
      swapQtyPerUnit?: number;
    }> = [
      {
        productId: 'jogoQ',
        sku: 'jogoQ_v1',
        quantity: 1,
        note: 'Fronha trocada: Presente Grátis',
      },
    ];
    const result = sanitizeSwaps(items, productMap(queenSet));
    expect(result[0].note).toBeUndefined();
    expect(result[0].swapSku).toBeUndefined();
  });

  it('CRÍTICO: swapSku apontando pra produto que não é Fronha é removido', () => {
    const items = [
      {
        productId: 'jogoQ',
        sku: 'jogoQ_v1',
        quantity: 1,
        swapSku: 'travesseiro1_v1',
        swapQtyPerUnit: 2,
      },
    ];
    const result = sanitizeSwaps(items, productMap(queenSet, notPillowcase));
    expect(result[0].swapSku).toBeUndefined();
  });

  it('CRÍTICO: item principal que não é Jogo de Cama não pode ter swap', () => {
    const sheet: ProductLookup = { id: 'lencol1', name: 'Lençol Branco', active: true, category: 'Lençóis' };
    const items = [
      {
        productId: 'lencol1',
        sku: 'lencol1_v1',
        quantity: 1,
        swapSku: 'fronhaX_v1',
        swapQtyPerUnit: 2,
      },
    ];
    const result = sanitizeSwaps(items, productMap(sheet, activePillowcase));
    expect(result[0].swapSku).toBeUndefined();
  });

  it('fronha desativada: swap é removido, item continua', () => {
    const inactivePillowcase: ProductLookup = {
      id: 'fronhaY',
      name: 'Fronha Descontinuada',
      active: false,
      category: 'Fronhas',
    };
    const items = [
      {
        productId: 'jogoQ',
        sku: 'jogoQ_v1',
        quantity: 1,
        swapSku: 'fronhaY_v1',
        swapQtyPerUnit: 2,
      },
    ];
    const result = sanitizeSwaps(items, productMap(queenSet, inactivePillowcase));
    expect(result[0].swapSku).toBeUndefined();
    expect(result[0].productId).toBe('jogoQ');
  });

  it('swapSku de produto inexistente é removido', () => {
    const items = [
      {
        productId: 'jogoQ',
        sku: 'jogoQ_v1',
        quantity: 1,
        swapSku: 'produtoQueNaoExiste_v1',
        swapQtyPerUnit: 2,
      },
    ];
    const result = sanitizeSwaps(items, productMap(queenSet));
    expect(result[0].swapSku).toBeUndefined();
  });
});
