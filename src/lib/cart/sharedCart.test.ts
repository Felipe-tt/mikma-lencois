import type { Firestore } from 'firebase-admin/firestore';
import { describe, it, expect } from 'vitest';

import type { CartItem } from '@/types';

import { MAX_SHARED_LINES, MAX_SHARED_QTY, MEMBERS_MAX, TOKEN_RE, VIEWER_TTL_MS, VIEWERS_MAX } from './constants';
import {
  activeViewers,
  applySharedOp,
  lineKey,
  restoreOp,
  swapFieldsFrom,
  withMember,
  withSwappedLine,
} from './sharedCart';

type Docs = Record<string, Record<string, Record<string, unknown>>>;

/** Firestore falso: só collection(x).doc(y).get(). */
function fakeDb(docs: Docs): Firestore {
  return {
    collection: (c: string) => ({
      doc: (id: string) => ({
        get: async () => ({ id, exists: !!docs[c]?.[id], data: () => docs[c]?.[id] }),
      }),
    }),
  } as unknown as Firestore;
}

const variant = { id: 'v1', size: 'queen', color: 'Branco' };
const sheet = { name: 'Lençol Queen', price: 120, category: 'Lençóis', images: ['a.jpg'], variants: [variant] };
const beddingSet = {
  name: 'Jogo Queen',
  price: 300,
  category: 'Jogos de cama',
  fronhaCount: 2,
  images: [],
  variants: [variant],
};
const pillowcase = {
  name: 'Fronha Rosa',
  price: 40,
  category: 'Fronhas',
  images: [],
  variants: [{ id: 'f1', size: 'unico', color: 'Rosa' }],
};

const stock = { lencol_v1: { quantity: 50 }, jogo_v1: { quantity: 50 }, fronha_f1: { quantity: 50 } };
const base: Docs = {
  products: { lencol: sheet, jogo: beddingSet, fronha: pillowcase, inativo: { ...sheet, active: false } },
  inventory: stock,
};
const item = (over: Partial<CartItem> = {}): CartItem =>
  ({
    productId: 'lencol',
    productName: 'Lençol Queen',
    sku: 'lencol_v1',
    variant,
    quantity: 1,
    unitPrice: 120,
    image: 'a.jpg',
    ...over,
  }) as CartItem;

describe('applySharedOp: add', () => {
  it('monta o item com preço e nome do banco', async () => {
    const r = await applySharedOp(fakeDb(base), [], { op: 'add', productId: 'lencol', variantId: 'v1' });
    expect(r).toEqual({
      items: [expect.objectContaining({ sku: 'lencol_v1', unitPrice: 120, productName: 'Lençol Queen', quantity: 1 })],
      text: 'adicionou Lençol Queen',
    });
  });

  it('soma na linha que já existe', async () => {
    const r = await applySharedOp(fakeDb(base), [item()], { op: 'add', productId: 'lencol', variantId: 'v1' });
    expect('items' in r && r.items).toEqual([expect.objectContaining({ quantity: 2 })]);
  });

  it('recusa produto inativo, inexistente, variante errada ou id estranho', async () => {
    for (const [productId, variantId] of [
      ['inativo', 'v1'],
      ['nada', 'v1'],
      ['lencol', 'x'],
      ['../x', 'v1'],
    ]) {
      expect(await applySharedOp(fakeDb(base), [], { op: 'add', productId, variantId })).toEqual({
        error: 'Produto indisponível.',
      });
    }
  });

  it('respeita o estoque livre (quantidade menos reservado)', async () => {
    const db = fakeDb({ ...base, inventory: { ...stock, lencol_v1: { quantity: 3, reserved: 2 } } });
    expect(await applySharedOp(db, [item()], { op: 'add', productId: 'lencol', variantId: 'v1' })).toEqual({
      error: 'Sem mais unidades em estoque.',
    });
  });

  it('trata variação sem estoque cadastrado como esgotada', async () => {
    const db = fakeDb({ ...base, inventory: {} });
    expect(await applySharedOp(db, [], { op: 'add', productId: 'lencol', variantId: 'v1' })).toEqual({
      error: 'Sem mais unidades em estoque.',
    });
  });

  it('limita linhas e quantidade', async () => {
    const full = Array.from({ length: MAX_SHARED_LINES }, (_, n) => item({ sku: `p${n}_v1` }));
    expect(await applySharedOp(fakeDb(base), full, { op: 'add', productId: 'lencol', variantId: 'v1' })).toEqual({
      error: 'O carrinho já está cheio.',
    });
    expect(
      await applySharedOp(fakeDb(base), [item({ quantity: MAX_SHARED_QTY })], {
        op: 'add',
        productId: 'lencol',
        variantId: 'v1',
      }),
    ).toEqual({ error: 'Sem mais unidades em estoque.' });
  });
});

describe('applySharedOp: qty', () => {
  it('muda a quantidade e tira com zero', async () => {
    const db = fakeDb(base);
    const r = await applySharedOp(db, [item()], { op: 'qty', line: 'lencol_v1', quantity: 3 });
    expect('items' in r && r.items[0].quantity).toBe(3);
    expect(await applySharedOp(db, [item()], { op: 'qty', line: 'lencol_v1', quantity: 0 })).toEqual({
      items: [],
      text: 'tirou Lençol Queen',
    });
  });

  it('recusa quantidade inválida e linha que já saiu', async () => {
    const db = fakeDb(base);
    for (const quantity of [-1, 1.5, MAX_SHARED_QTY + 1]) {
      expect(await applySharedOp(db, [item()], { op: 'qty', line: 'lencol_v1', quantity })).toEqual({
        error: 'Quantidade inválida.',
      });
    }
    expect(await applySharedOp(db, [], { op: 'qty', line: 'lencol_v1', quantity: 1 })).toEqual({
      error: 'Esse item já saiu do carrinho.',
    });
  });

  it('só confere estoque quando aumenta', async () => {
    const db = fakeDb({ ...base, inventory: { ...stock, lencol_v1: { quantity: 1 } } });
    expect(await applySharedOp(db, [item({ quantity: 1 })], { op: 'qty', line: 'lencol_v1', quantity: 2 })).toEqual({
      error: 'Sem mais unidades em estoque.',
    });
    expect(
      'items' in (await applySharedOp(db, [item({ quantity: 3 })], { op: 'qty', line: 'lencol_v1', quantity: 2 })),
    ).toBe(true);
  });

  it('confere a fronha trocada ao aumentar', async () => {
    const db = fakeDb({ ...base, inventory: { ...stock, fronha_f1: { quantity: 4 } } });
    const withPillowcase = item({
      productId: 'jogo',
      sku: 'jogo_v1',
      swapSku: 'fronha_f1',
      swapQtyPerUnit: 2,
      note: 'Fronha Rosa',
      quantity: 2,
    });
    const line = lineKey(withPillowcase);
    expect(await applySharedOp(db, [withPillowcase], { op: 'qty', line, quantity: 3 })).toEqual({
      error: 'Essa fronha está sem estoque.',
    });
    expect('items' in (await applySharedOp(db, [withPillowcase], { op: 'qty', line, quantity: 1 }))).toBe(true);
  });
});

describe('applySharedOp: swap', () => {
  const j = item({ productId: 'jogo', productName: 'Jogo Queen', sku: 'jogo_v1', quantity: 2 });

  it('troca a fronha de um jogo de cama', async () => {
    const r = await applySharedOp(fakeDb(base), [j], { op: 'swap', line: 'jogo_v1', swapSku: 'fronha_f1' });
    // Queen tem 2 fronhas: usa 1 par da fronha avulsa por jogo.
    expect(r).toEqual({
      items: [
        expect.objectContaining({ swapSku: 'fronha_f1', swapQtyPerUnit: 1, note: 'Fronha trocada: Fronhas Rosa' }),
      ],
      text: 'trocou a fronha de Jogo Queen',
    });
    if ('items' in r) expect(lineKey(r.items[0])).toBe('jogo_v1::Fronha trocada: Fronhas Rosa');
  });

  it('volta para a fronha padrão e junta com a linha igual', async () => {
    const swapped = { ...j, quantity: 1, swapSku: 'fronha_f1', swapQtyPerUnit: 2, note: 'Fronha trocada: Fronha Rosa' };
    const r = await applySharedOp(fakeDb(base), [j, swapped], { op: 'swap', line: lineKey(swapped), swapSku: null });
    expect('items' in r && r.items).toEqual([expect.objectContaining({ sku: 'jogo_v1', quantity: 3 })]);
    if ('items' in r) expect(r.items[0].swapSku).toBeUndefined();
  });

  it('recusa fora de jogo de cama, fronha inválida ou sem estoque', async () => {
    expect(
      await applySharedOp(fakeDb(base), [item()], { op: 'swap', line: 'lencol_v1', swapSku: 'fronha_f1' }),
    ).toEqual({ error: 'Esse item não tem troca de fronha.' });
    expect(await applySharedOp(fakeDb(base), [j], { op: 'swap', line: 'jogo_v1', swapSku: 'lencol_v1' })).toEqual({
      error: 'Fronha indisponível.',
    });
    // 2 jogos precisam de 2 pares; só há 1.
    const db = fakeDb({ ...base, inventory: { ...stock, fronha_f1: { quantity: 1 } } });
    expect(await applySharedOp(db, [j], { op: 'swap', line: 'jogo_v1', swapSku: 'fronha_f1' })).toEqual({
      error: 'Essa fronha está sem estoque.',
    });
  });
});

describe('applySharedOp: add já com fronha e quantidade', () => {
  it('jogo entra com a fronha trocada e a quantidade escolhida', async () => {
    const r = await applySharedOp(fakeDb(base), [], {
      op: 'add',
      productId: 'jogo',
      variantId: 'v1',
      swapSku: 'fronha_f1',
      quantity: 2,
    });
    expect(r).toEqual({
      items: [
        expect.objectContaining({
          sku: 'jogo_v1',
          quantity: 2,
          swapSku: 'fronha_f1',
          swapQtyPerUnit: 1,
          note: 'Fronha trocada: Fronhas Rosa',
        }),
      ],
      text: 'adicionou Jogo Queen com outra fronha',
    });
  });

  it('não mistura com a linha do mesmo jogo com a fronha padrão', async () => {
    const standard = item({ productId: 'jogo', productName: 'Jogo Queen', sku: 'jogo_v1', quantity: 1 });
    const r = await applySharedOp(fakeDb(base), [standard], {
      op: 'add',
      productId: 'jogo',
      variantId: 'v1',
      swapSku: 'fronha_f1',
    });
    expect('items' in r && r.items.map(i => [lineKey(i), i.quantity])).toEqual([
      ['jogo_v1', 1],
      ['jogo_v1::Fronha trocada: Fronhas Rosa', 1],
    ]);
  });

  it('confere o estoque da fronha e recusa troca fora de jogo', async () => {
    const db = fakeDb({ ...base, inventory: { ...stock, fronha_f1: { quantity: 1 } } });
    expect(
      await applySharedOp(db, [], { op: 'add', productId: 'jogo', variantId: 'v1', swapSku: 'fronha_f1', quantity: 2 }),
    ).toEqual({ error: 'Essa fronha está sem estoque.' });
    expect(
      await applySharedOp(fakeDb(base), [], { op: 'add', productId: 'lencol', variantId: 'v1', swapSku: 'fronha_f1' }),
    ).toEqual({ error: 'Esse item não tem troca de fronha.' });
    expect(
      await applySharedOp(fakeDb(base), [], { op: 'add', productId: 'lencol', variantId: 'v1', quantity: 0 }),
    ).toEqual({ error: 'Quantidade inválida.' });
  });
});

describe('restoreOp: desfazer item tirado', () => {
  it('devolve a linha com fronha sem mexer no mesmo jogo com a fronha padrão', async () => {
    const standard = item({ productId: 'jogo', productName: 'Jogo Queen', sku: 'jogo_v1', quantity: 2 });
    const removed = item({
      productId: 'jogo',
      productName: 'Jogo Queen',
      sku: 'jogo_v1',
      quantity: 3,
      swapSku: 'fronha_f1',
      swapQtyPerUnit: 1,
      note: 'Fronha trocada: Fronhas Rosa',
    });
    const r = await applySharedOp(fakeDb(base), [standard], restoreOp(removed));
    expect('items' in r && r.items.map(i => [lineKey(i), i.quantity])).toEqual([
      ['jogo_v1', 2],
      [lineKey(removed), 3],
    ]);
  });

  it('linha comum volta com a mesma quantidade', async () => {
    expect(restoreOp(item({ quantity: 4 }))).toEqual({ op: 'add', productId: 'lencol', variantId: 'v1', quantity: 4 });
    const r = await applySharedOp(fakeDb(base), [], restoreOp(item({ quantity: 4 })));
    expect('items' in r && r.items).toEqual([expect.objectContaining({ sku: 'lencol_v1', quantity: 4 })]);
  });
});

describe('TOKEN_RE', () => {
  it('aceita só tokens de 22 caracteres url-safe', () => {
    expect(TOKEN_RE.test('abcdefghij_-KLMNOPQRST')).toBe(true);
    expect(TOKEN_RE.test('curto')).toBe(false);
    expect(TOKEN_RE.test('abcdefghij/-KLMNOPQRST')).toBe(false);
  });
});

describe('withMember: quem entrou pelo link', () => {
  it('entra com a hora, sem repetir quem já estava', () => {
    expect(withMember(undefined, 'a', 10)).toEqual({ a: 10 });
    expect(withMember({ a: 10, b: 20 }, 'a', 30)).toEqual({ a: 30, b: 20 });
  });

  it('no teto, sai quem entrou há mais tempo', () => {
    const full = Object.fromEntries(Array.from({ length: MEMBERS_MAX }, (_, i) => [`u${i}`, i]));
    const later = withMember(full, 'novo', 1000);
    expect(Object.keys(later)).toHaveLength(MEMBERS_MAX);
    expect(later.novo).toBe(1000);
    expect(later.u0).toBeUndefined();
    expect(later[`u${MEMBERS_MAX - 1}`]).toBe(MEMBERS_MAX - 1);
  });
});

describe('activeViewers: quem está com o link aberto', () => {
  const TTL = VIEWER_TTL_MS;
  it('tira quem sumiu, renova quem mandou sinal', () => {
    const now = 10 * TTL;
    const out = activeViewers({ velho: { name: 'A', at: now - TTL }, b: { name: 'B', at: now - 1000 } }, 'c', 'C', now);
    expect(out).toEqual({ c: { name: 'C', at: now }, b: { name: 'B', at: now - 1000 } });
  });

  it('guarda só os mais recentes, sem tirar o dono', () => {
    const now = 10 * TTL;
    const many = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`v${i}`, { at: now - 1000 - i }]));
    const out = activeViewers({ ...many, owner: { name: 'Dono', at: now - 60_000 } }, 'novo', 'N', now);
    expect(Object.keys(out)).toHaveLength(VIEWERS_MAX);
    expect(out.novo).toEqual({ name: 'N', at: now });
    expect(out.owner).toBeDefined();
    expect(out.v0).toBeDefined();
    expect(out.v99).toBeUndefined();
  });

  it('sem id novo só limpa a lista', () => {
    expect(activeViewers(undefined, undefined, 'X', 1)).toEqual({});
  });
});

describe('withSwappedLine e swapFieldsFrom', () => {
  const beddingSet = { fronhaCount: 4, variants: [{ id: 'v1', size: 'king' }] } as unknown as Parameters<
    typeof swapFieldsFrom
  >[0];
  const blue = {
    name: 'Par de Fronhas Azul',
    images: ['/a.jpg'],
    variants: [{ id: 'v1', colorName: 'Azul' }],
  } as unknown as Parameters<typeof swapFieldsFrom>[1];
  const line = {
    productId: 'j',
    productName: 'Jogo',
    sku: 'j_v1',
    quantity: 2,
    unitPrice: 100,
    image: '',
    variant: { id: 'v1' },
  } as unknown as CartItem;

  it('troca a fronha e volta para a do jogo', () => {
    const swap = swapFieldsFrom(beddingSet, blue, 'f_v1');
    expect(swap).toEqual({
      note: 'Fronha trocada: Fronhas Azul',
      swapSku: 'f_v1',
      swapQtyPerUnit: 2,
      swapImage: '/a.jpg',
    });
    const [swapped] = withSwappedLine([line], line, swap);
    expect(swapped).toMatchObject({ swapSku: 'f_v1', quantity: 2 });
    const [back] = withSwappedLine([swapped], swapped, null);
    expect(back).toEqual(line);
  });

  it('junta com a linha igual que já existe', () => {
    const swap = swapFieldsFrom(beddingSet, blue, 'f_v1');
    const twin = { ...line, ...swap, quantity: 1 };
    const out = withSwappedLine([line, twin], line, swap);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ swapSku: 'f_v1', quantity: 3 });
  });
});

describe('applySharedOp: estoque somado entre linhas', () => {
  const standard = (quantity: number) =>
    item({ productId: 'jogo', productName: 'Jogo Queen', sku: 'jogo_v1', quantity });
  const swapped = (quantity: number) =>
    item({
      productId: 'jogo',
      productName: 'Jogo Queen',
      sku: 'jogo_v1',
      quantity,
      swapSku: 'fronha_f1',
      swapQtyPerUnit: 1,
      note: 'Fronha trocada: Fronhas Rosa',
    });

  it('o mesmo jogo com e sem fronha trocada não passa do estoque', async () => {
    const db = fakeDb({ ...base, inventory: { ...stock, jogo_v1: { quantity: 3 } } });
    expect(
      await applySharedOp(db, [standard(2)], {
        op: 'add',
        productId: 'jogo',
        variantId: 'v1',
        swapSku: 'fronha_f1',
        quantity: 2,
      }),
    ).toEqual({ error: 'Sem mais unidades em estoque.' });
    expect(
      'items' in
        (await applySharedOp(db, [standard(2)], {
          op: 'add',
          productId: 'jogo',
          variantId: 'v1',
          swapSku: 'fronha_f1',
        })),
    ).toBe(true);
    expect(await applySharedOp(db, [standard(2), swapped(1)], { op: 'qty', line: 'jogo_v1', quantity: 3 })).toEqual({
      error: 'Sem mais unidades em estoque.',
    });
  });

  it('a fronha avulsa e a da troca somam', async () => {
    const db = fakeDb({ ...base, inventory: { ...stock, fronha_f1: { quantity: 2 } } });
    const avulsa = item({ productId: 'fronha', productName: 'Fronha Rosa', sku: 'fronha_f1', quantity: 2 });
    expect(
      await applySharedOp(db, [avulsa, standard(1)], { op: 'swap', line: 'jogo_v1', swapSku: 'fronha_f1' }),
    ).toEqual({ error: 'Essa fronha está sem estoque.' });
    expect(
      await applySharedOp(db, [swapped(1)], { op: 'add', productId: 'fronha', variantId: 'f1', quantity: 2 }),
    ).toEqual({ error: 'Sem mais unidades em estoque.' });
  });

  it('não aumenta linha de produto desativado ou variação apagada, mas tira', async () => {
    const db = fakeDb({
      ...base,
      products: { ...base.products, lencol: { ...sheet, variants: [{ ...variant, id: 'v2' }] } },
    });
    expect(await applySharedOp(db, [item()], { op: 'qty', line: 'lencol_v1', quantity: 2 })).toEqual({
      error: 'Produto indisponível.',
    });
    expect(
      await applySharedOp(db, [item({ productId: 'inativo' })], { op: 'qty', line: 'lencol_v1', quantity: 2 }),
    ).toEqual({ error: 'Produto indisponível.' });
    expect(
      'items' in (await applySharedOp(db, [item({ quantity: 2 })], { op: 'qty', line: 'lencol_v1', quantity: 1 })),
    ).toBe(true);
  });

  it('somar na linha existente usa o preço de agora', async () => {
    const r = await applySharedOp(fakeDb(base), [item({ unitPrice: 99 })], {
      op: 'add',
      productId: 'lencol',
      variantId: 'v1',
    });
    expect('items' in r && r.items[0]).toEqual(expect.objectContaining({ quantity: 2, unitPrice: 120 }));
  });
});
