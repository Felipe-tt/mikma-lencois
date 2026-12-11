import { describe, expect, it } from 'vitest';
import { pickMissing, storagePaths } from '../../../scripts/lib/restaurar-produtos.mjs';

const foto = (p: string) => `https://firebasestorage.googleapis.com/v0/b/x.appspot.com/o/${encodeURIComponent(p)}?alt=media&token=t`;

describe('restaurar produtos apagados', () => {
  const antigo = { name: 'firestore-2026-12-10', docs: [
    { p: 'products/a', d: { name: 'A velho' } },
    { p: 'products/b', d: { name: 'B' } },
    { p: 'products/c', d: { name: 'C' } },
    { p: 'inventory/b_casal', d: { productId: 'b', stock: 3 } },
  ] };
  const novo = { name: 'firestore-2026-12-11', docs: [
    { p: 'products/a', d: { name: 'A novo' } },
    { p: 'products/a/notas/1', d: { t: 1 } },
    { p: 'products/c', d: { name: 'C' } },
    { p: 'inventory/a_king', d: { productId: 'a', stock: 1 } },
    { p: 'inventory/c_queen', d: { productId: 'c', stock: 2 } },
  ] };

  it('traz só os que sumiram, do backup mais novo, com estoque e subcoleções', () => {
    const r = pickMissing([novo, antigo], new Set(['c']));
    expect(r.map(x => x.id)).toEqual(['a', 'b']);
    const a = r[0];
    expect(a.backup).toBe('firestore-2026-12-11');
    expect(a.data.name).toBe('A novo');
    expect(a.docs.map((x: { p: string }) => x.p).sort()).toEqual(['inventory/a_king', 'products/a', 'products/a/notas/1']);
    expect(r[1].backup).toBe('firestore-2026-12-10');
    expect(r[1].docs.map((x: { p: string }) => x.p)).toEqual(['products/b', 'inventory/b_casal']);
  });

  it('filtra pelos ids pedidos', () => {
    expect(pickMissing([novo, antigo], new Set(), new Set(['b'])).map(x => x.id)).toEqual(['b']);
  });

  it('acha as fotos do Storage nas URLs do produto', () => {
    expect(storagePaths({ images: [foto('products/x/1.webp'), 'https://outro.site/o/nada?x'], cores: { azul: foto('products/x/azul.webp') } }))
      .toEqual(['products/x/1.webp', 'products/x/azul.webp']);
  });
});
