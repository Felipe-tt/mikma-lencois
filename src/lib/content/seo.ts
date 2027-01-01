import type { Metadata } from 'next';

import type { PublicCardFees } from '@/lib/payments/gatewayFees';
import { listedPriceCents } from '@/lib/payments/orderPricing';

const SITE_NAME = 'Mikma Lençóis';

// O que a loja vende, numa frase só: usada na descrição do site e nos dados
// estruturados que Google e assistentes (Gemini etc.) leem. Sem isso eles
// completavam com produtos que a loja não tem (edredons, cobre-leitos).
export const STORE_SUMMARY =
  'Loja de fábrica em Blumenau (SC) de lençóis, fronhas e jogos de lençol em malha 100% algodão.';
export const SITE_DESCRIPTION =
  'Lençóis, fronhas e jogos de lençol em malha 100% algodão, direto da fábrica em Blumenau. Entrega local em Blumenau e envio para todo o Brasil.';

/** Nome do site para o Google: sem isso ele mostra "mikma.com.br" no lugar
 *  do nome em cima do resultado de busca. */
export const WEBSITE_JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  '@id': 'https://mikma.com.br/#website',
  name: SITE_NAME,
  alternateName: ['Mikma', 'Mikma Lençóis Blumenau'],
  url: 'https://mikma.com.br/',
  publisher: { '@id': 'https://mikma.com.br/#loja' },
  potentialAction: {
    '@type': 'SearchAction',
    target: 'https://mikma.com.br/produtos?q={search_term_string}',
    'query-input': 'required name=search_term_string',
  },
};

/** Dados da loja (schema.org) presentes em todas as páginas. */
export const STORE_JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'Store',
  // Mesmo @id do bloco com endereço e telefone do layout da loja: o Google
  // junta os dois numa entidade só (antes eram dois sites e duas lojas).
  '@id': 'https://mikma.com.br/#loja',
  name: SITE_NAME,
  url: 'https://mikma.com.br/',
  logo: 'https://mikma.com.br/favicon-192-google.png',
  image: 'https://mikma.com.br/og-mikma.jpg',
  description: STORE_SUMMARY,
  address: { '@type': 'PostalAddress', addressLocality: 'Blumenau', addressRegion: 'SC', addressCountry: 'BR' },
  parentOrganization: { '@type': 'Organization', name: 'GPM Têxtil' },
  // Marca registrada no INPI (lib/content/legal.ts): a mesma dos produtos.
  brand: { '@type': 'Brand', name: SITE_NAME, logo: 'https://mikma.com.br/favicon-192-google.png' },
  // Sem "makesOffer" com Product: o Google trata cada Product como produto à
  // venda e exige preço ou avaliação (erro crítico em "Snippets do produto").
  // A descrição acima já diz o que a loja vende.
};

const OG_IMAGE = {
  url: '/og-mikma.jpg',
  width: 1200,
  height: 630,
  alt: 'Mikma Lençóis · Lençóis, fronhas e jogos de lençol',
};

/** Base do Open Graph. O Next substitui o objeto `openGraph` inteiro em cada
 *  página (não mescla com o do layout): sem espalhar esta base, catálogo e
 *  Sobre perdiam imagem, nome do site e idioma nas prévias de compartilhamento. */
export const baseOpenGraph = {
  type: 'website' as const,
  locale: 'pt_BR',
  siteName: SITE_NAME,
  images: [OG_IMAGE],
};

/** Open Graph + Twitter de uma página, com título e descrição dela. */
export function shareMeta(opts: {
  title: string;
  description?: string;
  path: string;
  images?: Array<{ url: string; alt?: string; width?: number; height?: number }>;
}): Pick<Metadata, 'openGraph' | 'twitter'> {
  const title = `${opts.title} · ${SITE_NAME}`;
  const images = opts.images && opts.images.length > 0 ? opts.images : baseOpenGraph.images;
  return {
    openGraph: { ...baseOpenGraph, title, description: opts.description, url: opts.path, images },
    twitter: { card: 'summary_large_image', title, description: opts.description, images: images.map(i => i.url) },
  };
}

/**
 * Indexação de /produtos. Categoria que não existe no catálogo (link velho
 * ou digitado) vira lista vazia: fica fora do índice e aponta para o
 * catálogo geral, senão cada ?categoria=qualquer-coisa era uma página
 * própria no Google. Busca também não entra.
 */
export function catalogIndexing(opts: { categoria?: string; q?: string; categories: string[] }): {
  canonical: string;
  index: boolean;
} {
  // Catálogo vazio é falha de leitura: sem lista não dá para julgar.
  const known = !!opts.categoria && (opts.categories.length === 0 || opts.categories.includes(opts.categoria));
  const canonical = known ? `/produtos?categoria=${encodeURIComponent(opts.categoria!)}` : '/produtos';
  return { canonical, index: !opts.q && (!opts.categoria || known) };
}

/**
 * Peças à venda inteiras, só das variações que o produto ainda tem: estoque
 * de variação removida não conta (a página não deixa comprar). Meio par de
 * fronha também não. Mesma conta da caixa de compra e do feed do Google.
 */
export function sellableStock(
  productId: string,
  variantIds: string[],
  inventory: Array<{ sku: string; quantity: number; reserved: number }>,
): number {
  const skus = new Set(variantIds.map(v => `${productId}_${v}`));
  return inventory
    .filter(i => skus.has(i.sku))
    .reduce((sum, i) => sum + Math.max(0, Math.floor((i.quantity ?? 0) - (i.reserved ?? 0))), 0);
}

/**
 * Nota média e avaliações para o JSON-LD do produto. O comentário é
 * opcional: a contagem é de notas (ratingCount), e avaliação sem texto
 * sai sem reviewBody (texto vazio o Google aponta como problema).
 */
// summary: total e média de todas (a lista pode vir cortada nas mais recentes).
export function reviewsJsonLd(
  reviews: Array<{ userName: string; rating: number; comment?: string; createdAt: string }>,
  summary?: { count: number; average: number },
): Record<string, unknown> {
  if (reviews.length === 0) return {};
  const count = summary && summary.count >= reviews.length ? summary.count : reviews.length;
  const avg = count === summary?.count ? summary.average : reviews.reduce((s, r) => s + r.rating, 0) / reviews.length;
  return {
    aggregateRating: {
      '@type': 'AggregateRating',
      ratingValue: avg.toFixed(1),
      ratingCount: count,
      bestRating: 5,
      worstRating: 1,
    },
    review: reviews.slice(0, 5).map(r => ({
      '@type': 'Review',
      author: { '@type': 'Person', name: r.userName },
      reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5, worstRating: 1 },
      ...(r.comment?.trim() ? { reviewBody: r.comment.trim() } : {}),
      datePublished: r.createdAt,
    })),
  };
}

/**
 * Oferta (schema.org Offer) da página do produto. O preço é o do cartão, o
 * mesmo que a página mostra em destaque e o feed do Merchant Center envia:
 * preço diferente entre página, JSON-LD e feed é reprovado pelo Google.
 */
export function productOfferJsonLd(opts: {
  url: string;
  priceCents: number;
  cardFees?: Partial<PublicCardFees>;
  sellable: boolean;
  now?: Date;
}): Record<string, unknown> {
  const now = opts.now ?? new Date();
  return {
    '@type': 'Offer',
    url: opts.url,
    priceCurrency: 'BRL',
    price: (listedPriceCents(opts.priceCents, opts.cardFees) / 100).toFixed(2),
    // Daqui a um ano (AAAA-MM-DD).
    priceValidUntil: new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    availability: opts.sellable ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
    itemCondition: 'https://schema.org/NewCondition',
    // Direito de arrependimento (CDC art. 49): 7 dias corridos, ver
    // /trocas-e-devolucoes. O Merchant Center avisa quando falta.
    hasMerchantReturnPolicy: {
      '@type': 'MerchantReturnPolicy',
      applicableCountry: 'BR',
      returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
      merchantReturnDays: 7,
      returnMethod: 'https://schema.org/ReturnByMail',
    },
  };
}
