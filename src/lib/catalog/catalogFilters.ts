import { colorKey, formatColorName } from '@/lib/catalog/colorNameMatch';
import { hexToColorName } from '@/lib/catalog/colorNames';
import { colorDifference, labOf, toneOf } from '@/lib/catalog/colorTone';
import { foldText } from '@/lib/shared/text';
import type { Product } from '@/types';

type Filterable = Pick<Product, 'price' | 'variants'>;

// ─── Preço ──────────────────────────────────────────────────────────────────

/** Faixa de preço no PIX (o `price` do produto), em centavos: acima de `min`, até `max`. */
export interface PriceRange {
  /** Vai na URL: "ate-150", "150-250", "acima-250" (reais). */
  key: string;
  label: string;
  min?: number;
  max?: number;
}

const reais = (cents: number) => `R$ ${(cents / 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;

function rangeOf(min?: number, max?: number): PriceRange {
  if (min === undefined) return { key: `ate-${max! / 100}`, label: `Até ${reais(max!)}`, max };
  if (max === undefined) return { key: `acima-${min / 100}`, label: `Acima de ${reais(min)}`, min };
  return {
    key: `${min / 100}-${max / 100}`,
    label: `${reais(min)} a ${(max / 100).toLocaleString('pt-BR')}`,
    min,
    max,
  };
}

/** Faixa da URL. Vale qualquer valor em reais, para o link compartilhado continuar abrindo se o catálogo mudar. */
export function parsePriceRange(key: string | undefined): PriceRange | null {
  const m = /^(?:ate-(\d{1,5})|(\d{1,5})-(\d{1,5})|acima-(\d{1,5}))$/.exec(key ?? '');
  if (!m) return null;
  if (m[1]) return rangeOf(undefined, Number(m[1]) * 100);
  if (m[4]) return rangeOf(Number(m[4]) * 100);
  const [min, max] = [Number(m[2]) * 100, Number(m[3]) * 100];
  return min < max ? rangeOf(min, max) : null;
}

const inPriceRange = (p: Pick<Product, 'price'>, r: PriceRange) =>
  (r.min === undefined || p.price > r.min) && (r.max === undefined || p.price <= r.max);

/** Valor redondo (100, 50, 10, 5 ou 1 real) entre dois preços: o mais barato fica "até" ele, o outro acima. */
function roundCut(lo: number, hi: number): number | null {
  for (const step of [10000, 5000, 1000, 500, 100]) {
    const cut = Math.ceil(lo / step) * step;
    if (cut < hi) return cut;
  }
  return null;
}

/**
 * Até três faixas tiradas dos preços do catálogo, cada uma com mais ou
 * menos um terço dos produtos e com limite redondo ("Até R$ 150",
 * "R$ 150 a 250", "Acima de R$ 250"). Catálogo com um preço só não tem filtro.
 */
export function priceRanges(products: Array<Pick<Product, 'price'>>): PriceRange[] {
  const prices = products
    .map(p => p.price)
    .filter(n => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  const n = prices.length;
  // Onde dá para cortar: entre dois preços diferentes.
  const gaps: number[] = [];
  for (let i = 1; i < n; i++) if (prices[i - 1] < prices[i]) gaps.push(i);
  const cuts: number[] = [];
  for (const target of [n / 3, (2 * n) / 3]) {
    if (!gaps.length) break;
    const i = gaps.reduce((best, g) => (Math.abs(g - target) < Math.abs(best - target) ? g : best));
    const cut = roundCut(prices[i - 1], prices[i]);
    if (cut !== null && !cuts.includes(cut)) cuts.push(cut);
  }
  cuts.sort((a, b) => a - b);
  if (!cuts.length) return [];
  return [
    rangeOf(undefined, cuts[0]),
    ...cuts.slice(1).map((c, i) => rangeOf(cuts[i], c)),
    rangeOf(cuts[cuts.length - 1]),
  ];
}

// ─── Cor ────────────────────────────────────────────────────────────────────

/** Cor do filtro: uma ou mais cores do catálogo que, no tecido, parecem a mesma. */
export interface ColorGroup {
  /** Vai na URL: "branco", "azul-marinho". */
  key: string;
  name: string;
  hex: string;
  /** Cor clara: a bolinha precisa de borda para não sumir no fundo. */
  light: boolean;
  /** Cores (nome + hex) das variações que entram nesta. */
  members: Set<string>;
}

type Variant = Product['variants'][number];

function colorOf(v: Pick<Variant, 'color' | 'colorName'>): { id: string; name: string; hex: string } | null {
  const hex = v.color?.trim().toLowerCase() ?? '';
  if (!labOf(hex)) return null;
  const full = hex.startsWith('#') ? hex : `#${hex}`;
  const name = formatColorName(v.colorName?.trim() || hexToColorName(full));
  return { id: `${colorKey(name)}|${full}`, name, hex: full };
}

/** Abaixo disso (ΔE), duas cores de nomes diferentes viram uma no filtro: "Branco" e "Branco Neve". */
const SAME_COLOR = 6;

/**
 * Cores do catálogo para o filtro, da mais clara para a mais escura.
 * Mesmo nome (sem acento e caixa) é a mesma cor, qualquer que seja o hex;
 * nomes diferentes com hex quase igual também se juntam, com o nome da
 * que tem mais produtos.
 */
export function colorGroups(products: Array<Pick<Product, 'variants'>>): ColorGroup[] {
  const byName = new Map<string, { name: string; ids: Set<string>; hexes: Map<string, number>; products: number }>();
  for (const p of products) {
    const seen = new Set<string>();
    for (const v of p.variants ?? []) {
      const c = colorOf(v);
      if (!c) continue;
      const nameKey = c.id.split('|')[0];
      const g = byName.get(nameKey) ?? { name: c.name, ids: new Set(), hexes: new Map(), products: 0 };
      g.ids.add(c.id);
      g.hexes.set(c.hex, (g.hexes.get(c.hex) ?? 0) + 1);
      if (!seen.has(nameKey)) {
        seen.add(nameKey);
        g.products++;
      }
      byName.set(nameKey, g);
    }
  }
  const named = [...byName.values()]
    .map(g => {
      const hex = [...g.hexes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
      return { ...g, hex, lab: labOf(hex)! };
    })
    .sort((a, b) => b.products - a.products || a.name.localeCompare(b.name));
  const merged: Array<(typeof named)[number]> = [];
  for (const g of named) {
    const same = merged.find(m => colorDifference(m.lab, g.lab) < SAME_COLOR);
    if (same) for (const id of g.ids) same.ids.add(id);
    else merged.push({ ...g, ids: new Set(g.ids) });
  }
  const slug = (s: string) =>
    foldText(s)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  return merged
    .sort((a, b) => b.lab[0] - a.lab[0])
    .map(g => ({ key: slug(g.name), name: g.name, hex: g.hex, light: toneOf(g.hex) === 'claro', members: g.ids }));
}

// ─── Juntos ─────────────────────────────────────────────────────────────────

export interface CatalogFilter {
  size?: string;
  /** Uma ou mais cores: vale o produto que tem qualquer uma delas. */
  colors?: ColorGroup[];
  price?: PriceRange;
}

/**
 * Cores da URL ("cor=areia,branco"), na ordem em que aparecem, sem repetir.
 * Só valem as que existem em `groups`; o resto é ignorado, para o link
 * antigo continuar abrindo.
 */
export function parseColorParam(param: string | undefined, groups: ColorGroup[]): ColorGroup[] {
  const keys = new Set((param ?? '').split(',').map(k => k.trim().toLowerCase()));
  return groups.filter(g => keys.has(g.key));
}

/**
 * Valor de "cor" na URL com `key` trocada (entra se não estava, sai se
 * estava); sem `key`, as marcadas. Sempre na ordem do filtro: a mesma
 * escolha dá o mesmo link.
 */
export function colorParamToggling(groups: ColorGroup[], picked: string[], key?: string): string | undefined {
  const keys = groups.filter(g => picked.includes(g.key) !== (g.key === key)).map(g => g.key);
  return keys.join(',') || undefined;
}

/**
 * Produtos que passam em todos os filtros. Tamanho e cor valem para a
 * mesma variação: "King" e "Branco" não mostra o jogo que só é branco no
 * Casal. Duas cores somam: "Areia" e "Branco" mostra os dois.
 */
export function filterCatalog<T extends Filterable>(products: T[], f: CatalogFilter): T[] {
  return products.filter(
    p =>
      (!f.price || inPriceRange(p, f.price)) &&
      (!(f.size || f.colors?.length) ||
        (p.variants ?? []).some(v => {
          if (f.size && v.size !== f.size) return false;
          if (!f.colors?.length) return true;
          const id = colorOf(v)?.id ?? '';
          return f.colors.some(c => c.members.has(id));
        })),
  );
}
