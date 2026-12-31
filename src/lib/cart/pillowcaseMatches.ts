import { colorDifference, labOf } from '@/lib/catalog/colorTone';
import type { CartItem, Product } from '@/types';

const MAX = 3;

/** Lençol na sacola sem nenhuma fronha: o lençol vai sozinho no pacote, e a pessoa só percebe em casa. */
export function sheetsWithoutPillowcase(items: CartItem[], categoryOf: (productId: string) => string | undefined) {
  const categories = items.map(i => categoryOf(i.productId));
  // Categoria ainda não carregada pode ser fronha ou jogo: espera saber.
  if (!categories.length || categories.some(c => c !== 'Lençóis')) return [];
  return items;
}

/** Fronhas do catálogo da cor mais próxima à mais distante dos lençóis; uma variação de cada. */
export function pillowcaseMatches(sheets: CartItem[], catalog: Product[], stock: Record<string, number>): Product[] {
  const names = new Set(sheets.map(s => s.variant?.colorName?.toLowerCase()).filter(Boolean));
  const colors = sheets.map(s => labOf(s.variant?.color)).filter(c => c !== null);
  const distance = (p: Product) => {
    const v = p.variants[0];
    if (v.colorName && names.has(v.colorName.toLowerCase())) return 0;
    const lab = labOf(v.color);
    return lab && colors.length ? Math.min(...colors.map(c => colorDifference(c, lab))) : 1000;
  };
  return pillowcasesOf(catalog)
    .filter(p => (stock[pillowcaseSku(p)] ?? 0) > 0)
    .map(p => ({ p, d: distance(p) }))
    .sort((a, b) => a.d - b.d || a.p.name.localeCompare(b.p.name, 'pt-BR'))
    .slice(0, MAX)
    .map(({ p }) => p);
}

/** Só as de uma variação: com mais de uma, a escolha é na página do produto. */
export function pillowcasesOf(catalog: Product[]): Product[] {
  return catalog.filter(p => p.category === 'Fronhas' && p.variants?.length === 1);
}

export const pillowcaseSku = (p: Product) => `${p.id}_${p.variants[0].id}`;
