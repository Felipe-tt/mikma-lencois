import type { Metadata } from 'next';
import { cacheTag } from 'next/cache';
import Link from 'next/link';

import { ActiveFilters, ColorFilter, PriceFilter } from '@/components/product/CatalogFilters';
import { CatalogResults, CategoryTabs, LoadMoreLabel, SizeFilter } from '@/components/product/CatalogResults';
import { ProductCard } from '@/components/product/ProductCard';
import { SortSelect } from '@/components/product/SortSelect';
import { WeekPicks } from '@/components/product/WeekPicks';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconCube } from '@/components/ui/Icon';
import { getCatalog } from '@/lib/catalog/catalog';
import {
  colorGroups,
  colorParamToggling,
  filterCatalog,
  parseColorParam,
  parsePriceRange,
  priceRanges,
  type CatalogFilter,
} from '@/lib/catalog/catalogFilters';
import { pickFeatured } from '@/lib/catalog/featuredPicks';
import { SIZE_LABEL } from '@/lib/catalog/productOptions';
import { searchCatalog } from '@/lib/catalog/productSearch';
import { sizeDims } from '@/lib/catalog/sizeDims';
import { catalogIndexing, shareMeta } from '@/lib/content/seo';
import { getStoreSettings } from '@/lib/settings/settings';
import { linesForProduct, packageContents, parseTable, type PackageLine } from '@/lib/shipping/packageContents';
import type { Product } from '@/types';

interface Props {
  searchParams: Promise<{
    categoria?: string;
    tamanho?: string;
    preco?: string;
    cor?: string;
    q?: string;
    ordem?: string;
    pagina?: string;
  }>;
}

const PAGE_SIZE = 48;

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { categoria, q } = await searchParams;
  const categories = [...new Set((await getCatalog()).map(p => p.category).filter(Boolean))];
  const { canonical, index } = catalogIndexing({ categoria, q: q?.trim() || undefined, categories });
  const title = categoria ? `${categoria} | Produtos` : q ? `Busca por "${q}"` : 'Todos os produtos';
  const description = categoria
    ? `Confira nossa linha de ${categoria.toLowerCase()}: lençóis e fronhas com qualidade e conforto.`
    : 'Explore nosso catálogo completo de lençóis e fronhas.';
  return {
    title,
    description,
    // Ordenação e filtros geram a mesma lista em várias URLs: o Google
    // indexa só a da categoria (ou a geral). Busca e categoria que não
    // existe não são indexadas.
    alternates: { canonical },
    ...(index ? {} : { robots: { index: false, follow: true } }),
    ...shareMeta({ title, description, path: canonical }),
  };
}

/** Busca sem resultado: 4 sugestões da semana. Em cache porque a escolha usa a data. */
async function searchPicks(): Promise<Product[]> {
  'use cache';
  cacheTag('products');
  return pickFeatured(await getCatalog(), 4);
}

function getCategories(all: Product[]): Array<{ name: string; count: number }> {
  const map: Record<string, number> = {};
  for (const p of all) if (p.category) map[p.category] = (map[p.category] ?? 0) + 1;
  return Object.entries(map)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Medidas em cm de cada peça do produto (tabela da embalagem), para a busca. */
function measuresFor(lines: PackageLine[]) {
  return (p: Product): number[] =>
    linesForProduct(lines, {
      category: p.category,
      sizes: [...new Set((p.variants ?? []).map(v => SIZE_LABEL[v.size] ?? v.size))],
    }).flatMap(l =>
      l.pieces.flatMap(piece =>
        [piece.dims.l, piece.dims.c, piece.dims.a].filter((n): n is number => typeof n === 'number' && n > 0),
      ),
    );
}

// Tamanhos que dá para filtrar, na ordem da cama menor para a maior.
const SIZE_ORDER = ['berco', 'solteiro', 'casal', 'queen', 'king'];
const hasSize = (p: Product, size: string) => (p.variants ?? []).some(v => v.size === size);

function getSizes(all: Product[]): Array<{ key: string; label: string; count: number }> {
  return SIZE_ORDER.map(key => ({
    key,
    label: SIZE_LABEL[key] ?? key,
    count: all.filter(p => hasSize(p, key)).length,
  })).filter(s => s.count > 0);
}

function getProducts(
  all: Product[],
  cat?: string,
  sortOrder?: string,
  search?: string,
  page = 1,
  lines: PackageLine[] = [],
  filter: CatalogFilter = {},
): { products: Product[]; hasMore: boolean; approximate: boolean; total: number } {
  // Tamanho, cor e preço: tocar em "Casal" mostra só os produtos casal.
  const inCat = filterCatalog(
    all.filter(p => !cat || p.category === cat),
    filter,
  );
  // Busca e ordem por preço usam o catálogo inteiro; o resto pagina de 48 em 48.
  const wantsAll = !!search || sortOrder === 'preco_asc' || sortOrder === 'preco_desc';
  const max = wantsAll ? inCat.length : PAGE_SIZE * page;
  const hasMore = !wantsAll && inCat.length > max;
  const list = inCat.slice(0, max);
  // Busca: sem acento, plural, erro de digitação e medida ("158x198").
  const found = search
    ? searchCatalog(list, search, { measuresOf: measuresFor(lines) })
    : { products: list, approximate: false };
  const products = found.products;
  const approximate = found.approximate;
  const total = inCat.length;
  if (sortOrder === 'preco_asc') {
    return { products: [...products].sort((a, b) => a.price - b.price), hasMore, approximate, total };
  }
  if (sortOrder === 'preco_desc') {
    return { products: [...products].sort((a, b) => b.price - a.price), hasMore, approximate, total };
  }
  return { products, hasMore, approximate, total };
}

export default async function ProductsPage({ searchParams }: Props) {
  const { categoria, tamanho: sizeParam, preco, cor, q, ordem, pagina } = await searchParams;
  const search = q?.trim() || undefined;

  const page = Math.min(10, Math.max(1, Number(pagina) || 1));
  const [all, settings] = await Promise.all([getCatalog(), getStoreSettings()]);
  const lines = (() => {
    const t = parseTable(settings.sizeGuideColumns, settings.sizeGuideRows);
    return packageContents(t.columns, t.rows);
  })();
  // Tamanhos com produto na categoria escolhida. Trocar para uma categoria
  // sem aquele tamanho (ex.: Fronhas) volta a mostrar tudo, sem lista vazia.
  const inCategory = categoria ? all.filter(p => p.category === categoria) : all;
  const sizes = getSizes(inCategory);
  const size = sizeParam && sizes.some(sz => sz.key === sizeParam) ? sizeParam : undefined;
  // Cores com o nome agrupado no catálogo inteiro (a chave da URL não muda
  // de uma categoria para outra); só valem as que a categoria tem, como o tamanho.
  const colors = colorGroups(all).filter(g => filterCatalog(inCategory, { colors: [g] }).length > 0);
  // Mais de uma cor: "cor=areia,branco" mostra as duas (na ordem do filtro).
  const picked = parseColorParam(cor, colors);
  const pickedKeys = picked.map(g => g.key);
  // Faixas tiradas dos preços da categoria (fronha e jogo não cabem nas
  // mesmas). A da URL vale mesmo fora delas: o link compartilhado abre igual.
  const price = parsePriceRange(preco) ?? undefined;
  const ranges = priceRanges(inCategory);
  if (price && !ranges.some(r => r.key === price.key)) ranges.push(price);
  ranges.sort((a, b) => (a.min ?? 0) - (b.min ?? 0));
  const filter: CatalogFilter = { size, colors: picked, price };
  const { products, hasMore, approximate, total } = getProducts(all, categoria, ordem, search, page, lines, filter);
  const categories = getCategories(all);
  // Total real da categoria (a lista pode estar paginada), não só o que veio.
  const catalogTotal = total;
  const shownTotal = search ? products.length : Math.max(products.length, catalogTotal);
  // Links mantêm busca e ordem (antes a lateral do desktop perdia os dois).
  const hrefWith = (changes: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    const merged = {
      categoria,
      tamanho: size,
      preco: price?.key,
      cor: colorParamToggling(colors, pickedKeys),
      q: search,
      ordem,
      ...changes,
    };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    // Vírgula legível no link compartilhado: "cor=areia,branco", não "%2C".
    const qs = params.toString().replace(/%2C/gi, ',');
    return qs ? `/produtos?${qs}` : '/produtos';
  };
  const sizeLabel = size ? (SIZE_LABEL[size] ?? size) : undefined;
  const heading = search
    ? `“${search}”`
    : [categoria ?? (sizeLabel ? 'Produtos' : 'Todos os produtos'), sizeLabel].filter(Boolean).join(' ');

  // Categorias na ordem de quem compra: jogo, lençol, fronha, depois o resto.
  const CAT_ORDER = ['Jogos de cama', 'Lençóis', 'Fronhas'];
  const orderedCats = [...categories].sort((a, b) => {
    const ia = CAT_ORDER.indexOf(a.name),
      ib = CAT_ORDER.indexOf(b.name);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.name.localeCompare(b.name);
  });
  const allCount = categories.reduce((n, c) => n + c.count, 0);
  const priceLabel = price ? `${price.label} no PIX` : undefined;
  const hasFilter = !!(categoria || size || price || picked.length);
  // Busca que não achou nada: ordem, abas e filtros não teriam o que mudar.
  const nothing = !!search && !hasFilter && products.length === 0;
  // Filtros da busca sem resultado, em palavras: "Lençóis, Queen, Areia ou Branco".
  const colorLabel = picked.map(g => g.name).join(' ou ') || undefined;
  const filterLabel = [categoria, sizeLabel, colorLabel, priceLabel].filter(Boolean).join(', ');
  const clearHref = hrefWith({
    categoria: undefined,
    tamanho: undefined,
    preco: undefined,
    cor: undefined,
    pagina: undefined,
  });
  // Cada opção só aparece se a lista com ela não ficar vazia (com os outros filtros ligados).
  const inCatalog = (f: CatalogFilter) => filterCatalog(inCategory, { ...filter, ...f }).length > 0;
  // Tocar numa cor junta ela às marcadas; tocar numa marcada tira só ela.
  const toggleColor = (key: string) =>
    hrefWith({
      cor: colorParamToggling(colors, pickedKeys, key),
      pagina: undefined,
    });
  const priceItems = ranges
    .filter(r => r.key === price?.key || inCatalog({ price: r }))
    .map(r => ({
      key: r.key,
      label: r.label,
      href: hrefWith({ preco: r.key, pagina: undefined }),
      offHref: hrefWith({ preco: undefined, pagina: undefined }),
      on: r.key === price?.key,
    }));
  // Cada cor aparece se ela sozinha (com tamanho e preço) tem produto.
  const colorItems = colors
    .filter(g => pickedKeys.includes(g.key) || inCatalog({ colors: [g] }))
    .map(g => ({
      key: g.key,
      label: g.name,
      hex: g.hex,
      light: g.light,
      href: toggleColor(g.key),
      on: pickedKeys.includes(g.key),
    }));
  // Uma opção só não filtra nada; a marcada continua à vista mesmo sozinha.
  const showPrice = priceItems.length > 1 || !!price;
  const showColor = colorItems.length > 1 || picked.length > 0;
  const chips = [
    categoria && { param: 'categoria', label: categoria, href: hrefWith({ categoria: undefined, pagina: undefined }) },
    sizeLabel && { param: 'tamanho', label: sizeLabel, href: hrefWith({ tamanho: undefined, pagina: undefined }) },
    priceLabel && { param: 'preco', label: priceLabel, href: hrefWith({ preco: undefined, pagina: undefined }) },
    ...picked.map(g => ({ param: 'cor', color: g.key, label: g.name, href: toggleColor(g.key) })),
  ].filter((c): c is { param: string; color?: string; label: string; href: string } => !!c);
  // "Todos" do tamanho conta a categoria inteira, não o que o filtro deixou.
  // Na busca não mostra conta: dizia "4 itens" ao lado de "0 resultados".
  const catCount = categoria ? (categories.find(c => c.name === categoria)?.count ?? total) : allCount;

  return (
    <div>
      {/* ── Título ── */}
      <div className="container-shop pt-6 pb-4 sm:pt-9 sm:pb-5">
        <div className="flex flex-col items-start justify-between gap-4 min-[360px]:flex-row min-[360px]:items-end">
          <div className="min-w-0">
            <p className="mb-1.5 text-[13px] font-semibold text-faint">{search ? 'Resultado da busca' : 'Catálogo'}</p>
            <h1 className="font-display text-[1.9rem] leading-tight font-normal text-ink sm:text-4xl">{heading}</h1>
            <p className="tabular-nums mt-1.5 text-[12px] font-semibold text-faint">
              {shownTotal}{' '}
              {search ? (shownTotal === 1 ? 'resultado' : 'resultados') : shownTotal === 1 ? 'produto' : 'produtos'}
            </p>
          </div>
          <div className="shrink-0 pb-0.5">{!nothing && <SortSelect current={ordem} search={!!search} />}</div>
        </div>
      </div>

      {/* ── Categorias: abas fixas logo abaixo do cabeçalho do site ── */}
      {!nothing && orderedCats.length > 1 && (
        <div className="border-mist sticky top-(--shop-top) z-30 border-y bg-paper/92 backdrop-blur-md">
          <nav aria-label="Categoria" className="container-shop scrollbar-none overflow-x-auto overflow-y-hidden">
            <CategoryTabs
              showCount={!search}
              items={[
                { name: 'Tudo', key: undefined as string | undefined, count: allCount },
                ...orderedCats.map(c => ({ ...c, key: c.name })),
              ].map(c => ({
                name: c.name,
                value: c.key,
                count: c.count,
                href: hrefWith({ categoria: c.key, pagina: undefined }),
                on: categoria === c.key,
              }))}
            />
          </nav>
        </div>
      )}

      {/* scroll-mt: cabeçalho + abas (48), para a aba parar logo acima da lista. */}
      <div id="catalogo-lista" className="container-shop scroll-mt-[calc(var(--shop-top)+48px)] pt-5 pb-20 sm:pt-7">
        <div>
          {/* ── Tamanho: a cama desenhada na proporção de cada um ── */}
          {!nothing && sizes.length > 1 && (
            <nav
              aria-label="Tamanho"
              className="-mx-4 mb-6 scrollbar-none overflow-x-auto overflow-y-hidden px-4 sm:mx-0 sm:mb-8 sm:px-0"
            >
              <SizeFilter
                items={[
                  { key: undefined as string | undefined, label: 'Todos' },
                  ...sizes.map(sz => ({ key: sz.key as string | undefined, label: sz.label })),
                ].map(sz => {
                  const dims = sz.key ? sizeDims(sz.key, lines) : null;
                  return {
                    label: sz.label,
                    value: sz.key,
                    href: hrefWith({ tamanho: sz.key, pagina: undefined }),
                    on: size === sz.key,
                    widthCm: dims?.[0],
                    pillows: sz.key === 'solteiro' || sz.key === 'berco' ? (1 as const) : (2 as const),
                    caption: dims
                      ? `${dims[0]} x ${dims[1]}`
                      : search
                        ? '\u00a0'
                        : `${catCount} ${catCount === 1 ? 'item' : 'itens'}`,
                  };
                })}
              />
            </nav>
          )}

          {/* ── Preço e cor: uma linha cada, rolando de lado no celular ── */}
          {!nothing && (showPrice || showColor) && (
            <div className="mb-6 flex flex-col gap-1.5 sm:mb-8 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-10 sm:gap-y-2">
              {showPrice && (
                <nav
                  aria-label="Preço no PIX"
                  className="-mx-4 scrollbar-none overflow-x-auto overflow-y-hidden px-4 sm:mx-0 sm:px-0"
                >
                  <PriceFilter items={priceItems} />
                </nav>
              )}
              {showColor && (
                <nav
                  aria-label="Cor"
                  className="-mx-4 scrollbar-none overflow-x-auto overflow-y-hidden px-4 sm:mx-0 sm:px-0"
                >
                  <ColorFilter items={colorItems} />
                </nav>
              )}
            </div>
          )}

          {/* Grid */}
          <div className="min-w-0">
            <CatalogResults>
              <ActiveFilters chips={chips} clearHref={clearHref} />
              {approximate && products.length > 0 && (
                <p
                  role="status"
                  className="border border-mist mb-6 rounded-2xl bg-warm/50 px-4 py-3 text-[13px] leading-relaxed text-mid"
                >
                  Nada com todas as palavras de <strong className="font-semibold text-ink">“{search}”</strong>. Estes
                  são os mais parecidos.
                </p>
              )}
              {products.length === 0 ? (
                <>
                  <EmptyState
                    icon={
                      search ? (
                        <svg
                          aria-hidden="true"
                          width="40"
                          height="40"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                        >
                          <circle cx="11" cy="11" r="7" />
                          <path d="m20 20-3.5-3.5" />
                        </svg>
                      ) : (
                        <IconCube size={40} strokeWidth={1.5} strokeLinejoin="miter" />
                      )
                    }
                    title={
                      search
                        ? `Nada encontrado para “${search}”`
                        : hasFilter
                          ? 'Nenhum produto com esses filtros'
                          : 'Nenhum produto encontrado'
                    }
                    description={
                      search && hasFilter
                        ? `Nenhum em ${filterLabel}. Pode haver em outro tamanho ou categoria.`
                        : search
                          ? 'Confira a grafia ou tente uma palavra mais geral, como “lençol”, “casal” ou “fronha”.'
                          : hasFilter
                            ? `Nada em ${filterLabel}. Tire um dos filtros acima.`
                            : 'Ainda não há produtos cadastrados.'
                    }
                    actions={
                      search && hasFilter
                        ? [
                            // Mantém o que foi digitado e tira só os filtros.
                            { label: 'Buscar em todo o catálogo', href: clearHref },
                            { label: 'Ver todos os produtos', href: '/produtos', variant: 'outline' as const },
                          ]
                        : hasFilter
                          ? [{ label: 'Limpar filtros', href: clearHref }]
                          : search
                            ? [
                                { label: 'Ver todos os produtos', href: '/produtos' },
                                { label: 'Guia de tamanhos', href: '/guia-de-tamanhos', variant: 'outline' as const },
                              ]
                            : []
                    }
                  />
                  {search && <WeekPicks products={await searchPicks()} />}
                </>
              ) : (
                <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-9 xl:grid-cols-4 imenso:grid-cols-5">
                  {/* Prioridade alta só nas 2 primeiras (primeira linha no mobile);
                    mais que isso dilui o ganho e disputa banda com o LCP. */}
                  {products.map((p, i) => (
                    <ProductCard key={p.id} product={p} priority={i < 2} />
                  ))}
                </div>
              )}
              {hasMore && (
                <div className="mt-14 flex flex-col items-center gap-3">
                  <p className="tabular-nums text-[12.5px] text-faint">
                    Mostrando {products.length} de {shownTotal}
                  </p>
                  <Link href={hrefWith({ pagina: String(page + 1) })} scroll={false} className="btn-outline">
                    <LoadMoreLabel />
                  </Link>
                </div>
              )}
            </CatalogResults>
          </div>
        </div>
      </div>
    </div>
  );
}
