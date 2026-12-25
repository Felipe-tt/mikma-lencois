import { describe, expect, it } from 'vitest';

import { catalogIndexing, reviewsJsonLd, sellableStock } from '@/lib/content/seo';

describe('catalogIndexing', () => {
  const categories = ['Lençóis', 'Fronhas'];
  it('indexa o catálogo geral e as categorias que existem', () => {
    expect(catalogIndexing({ categories })).toEqual({ canonical: '/produtos', index: true });
    expect(catalogIndexing({ categoria: 'Lençóis', categories })).toEqual({
      canonical: '/produtos?categoria=Len%C3%A7%C3%B3is',
      index: true,
    });
  });
  it('categoria que não existe fica fora e aponta para o catálogo', () => {
    expect(catalogIndexing({ categoria: 'Edredons', categories })).toEqual({ canonical: '/produtos', index: false });
  });
  it('busca não é indexada', () => {
    expect(catalogIndexing({ q: 'casal', categories }).index).toBe(false);
  });
  it('sem catálogo (falha de leitura) não tira a categoria do índice', () => {
    expect(catalogIndexing({ categoria: 'Lençóis', categories: [] }).index).toBe(true);
  });
});

describe('sellableStock', () => {
  it('só conta as variações atuais do produto, em peças inteiras', () => {
    const inv = [
      { sku: 'p1_a', quantity: 2.5, reserved: 0 },
      { sku: 'p1_velha', quantity: 9, reserved: 0 },
      { sku: 'p1_b', quantity: 1, reserved: 3 },
    ];
    expect(sellableStock('p1', ['a', 'b'], inv)).toBe(2);
    expect(sellableStock('p1', ['b'], inv)).toBe(0);
  });
});

describe('reviewsJsonLd', () => {
  it('sem avaliação não manda nota', () => {
    expect(reviewsJsonLd([])).toEqual({});
  });
  it('conta notas (ratingCount) e omite texto vazio', () => {
    const out = reviewsJsonLd([
      { userName: 'Ana S.', rating: 5, comment: '', createdAt: '2026-01-01T00:00:00.000Z' },
      { userName: 'Bia C.', rating: 4, comment: ' Ótimo ', createdAt: '2026-01-02T00:00:00.000Z' },
    ]) as { aggregateRating: Record<string, unknown>; review: Array<Record<string, unknown>> };
    expect(out.aggregateRating).toMatchObject({ ratingValue: '4.5', ratingCount: 2 });
    expect(out.aggregateRating).not.toHaveProperty('reviewCount');
    expect(out.review[0]).not.toHaveProperty('reviewBody');
    expect(out.review[1].reviewBody).toBe('Ótimo');
  });
  it('lista cortada: total e média vêm do resumo de todas', () => {
    const out = reviewsJsonLd([{ userName: 'Ana S.', rating: 5, createdAt: '2026-01-01T00:00:00.000Z' }], {
      count: 140,
      average: 4.25,
    }) as { aggregateRating: Record<string, unknown> };
    expect(out.aggregateRating).toMatchObject({ ratingValue: '4.3', ratingCount: 140 });
  });
});
