import { AggregateField } from 'firebase-admin/firestore';
import type { Metadata } from 'next';
import { cacheLife, cacheTag } from 'next/cache';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { BuyBox } from '@/components/product/BuyBox';
import { BeddingSetBuyBox } from '@/components/product/JogoDeCamaBuyBox';
import { ProductCarousel } from '@/components/product/ProductCarousel';
import { ProductGallery } from '@/components/product/ProductGallery';
import { ProductReviews } from '@/components/product/ProductReviews';
import { TrackViewItem } from '@/components/product/TrackViewItem';
import { PackageIcon, PixSealIcon, TruckIcon } from '@/components/product/TrustIcons';
import { JsonLd } from '@/components/seo/JsonLd';
import { FABRIC_LABEL, DEFAULT_COMPOSITION, SIZE_LABEL } from '@/lib/catalog/productOptions';
import { toPublicReview } from '@/lib/catalog/reviews';
import { summarizeReviews, type ReviewSummary } from '@/lib/catalog/reviewSummary';
import type { PublicReview } from '@/lib/catalog/types';
import { productOfferJsonLd, reviewsJsonLd, sellableStock, shareMeta } from '@/lib/content/seo';
import { adminDb } from '@/lib/firebase/admin';
import { publicCardFees } from '@/lib/payments/gatewayFees';
import { isDocId } from '@/lib/platform/docId';
import { pauseNotice } from '@/lib/settings/salesPause';
import { getStoreSettings } from '@/lib/settings/settings';
import { linesForProduct, packageContents, parseTable } from '@/lib/shipping/packageContents';
import { serialize, publicProduct } from '@/lib/utils/serialize';
import type { Product, InventoryItem, Review } from '@/types';

interface Props {
  params: Promise<{ slug: string }>;
}

async function getProduct(id: string): Promise<Product | null> {
  const snap = await adminDb.collection('products').doc(id).get();
  if (!snap.exists || !snap.data()?.active) return null;
  return publicProduct<Product>({ id: snap.id, ...snap.data() });
}
async function getInventory(id: string): Promise<InventoryItem[]> {
  // select() reduz o payload: só campos necessários para exibir disponibilidade
  const snap = await adminDb
    .collection('inventory')
    .where('productId', '==', id)
    .select('variant', 'quantity', 'reserved', 'lowStockThreshold')
    .get();
  return snap.docs.map(d => serialize<InventoryItem>({ sku: d.id, ...d.data() }));
}
async function getRelated(product: Product): Promise<Product[]> {
  try {
    // limit(13) em vez de 12 já que filtramos o próprio produto
    const snap = await adminDb
      .collection('products')
      .where('active', '==', true)
      .where('category', '==', product.category)
      .limit(13)
      .get();
    const same = snap.docs
      .map(d => publicProduct<Product>({ id: d.id, ...d.data() }))
      .filter(p => p.id !== product.id)
      .slice(0, 12);
    if (same.length >= 4) return same;
    // Categoria com poucos produtos: completa com outros da loja pra não
    // sobrar meia linha vazia.
    const more = await adminDb.collection('products').where('active', '==', true).limit(12).get();
    const seen = new Set([product.id, ...same.map(p => p.id)]);
    const extra = more.docs.map(d => publicProduct<Product>({ id: d.id, ...d.data() })).filter(p => !seen.has(p.id));
    return [...same, ...extra].slice(0, 8);
  } catch {
    return [];
  }
}

const REVIEWS_LIMIT = 100;

async function getReviews(productId: string): Promise<{ reviews: PublicReview[]; summary: ReviewSummary }> {
  try {
    const base = adminDb.collection('reviews').where('productId', '==', productId);
    const snap = await base.orderBy('createdAt', 'desc').limit(REVIEWS_LIMIT).get();
    const reviews = snap.docs.map(d => toPublicReview(serialize<Review>({ id: d.id, ...d.data() })));
    const summary = summarizeReviews(reviews);
    // Lista cheia: total, média e distribuição contadas no banco. Antes
    // saíam só das 100 mais recentes (e o Google recebia "100 avaliações").
    if (snap.size >= REVIEWS_LIMIT) {
      try {
        const [overall, ...byRating] = await Promise.all([
          base.aggregate({ n: AggregateField.count(), media: AggregateField.average('rating') }).get(),
          ...[1, 2, 3, 4, 5].map(n => base.where('rating', '==', n).count().get()),
        ]);
        const { n, media } = overall.data();
        if (n > 0 && typeof media === 'number') {
          return {
            reviews,
            summary: {
              count: n,
              average: media,
              distribution: byRating.map(q => q.data().count) as ReviewSummary['distribution'],
            },
          };
        }
      } catch (err) {
        console.error('[produto] resumo das avaliações:', err);
      }
    }
    return { reviews, summary };
  } catch {
    return { reviews: [], summary: summarizeReviews([]) };
  }
}

// Só pra produtos "Jogos de cama" (já vêm com fronha inclusa): lista as
// Fronhas ativas do catálogo, pro cliente trocar a fronha padrão por
// outra cor/estampa na hora de comprar.
async function getPillowcaseOptions(product: Product): Promise<Product[]> {
  if (product.category !== 'Jogos de cama') return [];
  try {
    const snap = await adminDb
      .collection('products')
      .where('active', '==', true)
      .where('category', '==', 'Fronhas')
      .limit(30)
      .get();
    return snap.docs.map(d => publicProduct<Product>({ id: d.id, ...d.data() }));
  } catch {
    return [];
  }
}

// Estoque de cada Fronha candidata à troca, pra não deixar escolher uma
// que já está esgotada.
async function getPillowcaseInventory(pillowcaseIds: string[]): Promise<InventoryItem[]> {
  if (pillowcaseIds.length === 0) return [];
  try {
    const snap = await adminDb
      .collection('inventory')
      .where('productId', 'in', pillowcaseIds.slice(0, 30))
      .select('variant', 'quantity', 'reserved', 'lowStockThreshold', 'productId')
      .get();
    return snap.docs.map(d => serialize<InventoryItem>({ sku: d.id, ...d.data() }));
  } catch {
    return [];
  }
}

/**
 * Tudo que a página do produto lê do banco, numa entrada de cache só por
 * produto ('use cache', 5 min). generateMetadata e a página usam a mesma
 * entrada. O painel limpa na hora (revalidateTag 'products' ao salvar um
 * produto, 'avaliacoes-<id>' ao moderar uma avaliação) e toda mudança de
 * estoque limpa 'produto-<id>' (lib/inventory/revalidarEstoque.ts).
 */
async function getProductPage(id: string) {
  'use cache';
  cacheLife({ stale: 60, revalidate: 300, expire: 86_400 });
  cacheTag('products', `produto-${id}`, `avaliacoes-${id}`);
  if (!isDocId(id)) return null;
  const [product, inventory] = await Promise.all([getProduct(id), getInventory(id)]);
  if (!product) return null;
  const [related, { reviews, summary: reviewSummary }, pillowcaseOptions] = await Promise.all([
    getRelated(product),
    getReviews(product.id),
    getPillowcaseOptions(product),
  ]);
  // A página do Jogo de Cama mostra o estoque das fronhas para troca: a
  // venda de uma fronha também limpa esta entrada (lib/inventory/revalidarEstoque.ts).
  if (pillowcaseOptions.length) cacheTag(...pillowcaseOptions.map(f => `produto-${f.id}`));
  const pillowcaseInventory = await getPillowcaseInventory(pillowcaseOptions.map(f => f.id));
  return {
    product,
    inventory,
    related,
    reviews,
    reviewSummary,
    fronhaOptions: pillowcaseOptions,
    fronhaInventory: pillowcaseInventory,
  };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const p = (await getProductPage(slug))?.product;
  if (!p) return { title: 'Produto não encontrado' };
  return {
    title: p.name,
    description: p.description?.slice(0, 160),
    alternates: { canonical: `/produtos/${p.id}` },
    // Foto sem width/height: ela não é 1200x630 e dimensão errada faz o
    // WhatsApp/Facebook cortar a prévia.
    ...shareMeta({
      title: p.name,
      description: p.description?.slice(0, 160),
      path: `/produtos/${p.id}`,
      images: p.images[0] ? [{ url: p.images[0], alt: p.name }] : undefined,
    }),
  };
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const [data, s] = await Promise.all([getProductPage(slug), getStoreSettings()]);
  if (!data) notFound();
  const { product, inventory, related, reviews, reviewSummary, fronhaOptions, fronhaInventory } = data;
  const relatedSameCategory = related.every(p => p.category === product.category);

  // Size guide data from settings
  const sizeTable = parseTable(s.sizeGuideColumns, s.sizeGuideRows);
  const packageLines = linesForProduct(packageContents(sizeTable.columns, sizeTable.rows), {
    category: product.category,
    sizes: [...new Set(product.variants.map(v => SIZE_LABEL[v.size] ?? v.size))],
    fronhaCount: product.fronhaCount,
  });
  const sizeGuideNote = s.sizeGuideNote || '';
  // Especificações: o tecido é sempre malha; o resto, quando cadastrado.
  const specRows: Array<{ k: string; v: string; clay?: boolean }> = [
    { k: 'Tecido', v: FABRIC_LABEL },
    // Só título de malha (ex.: 30/1); "200" de cadastro de percal antigo não.
    ...(product.yarnCount && /^\d+\/\d+$/.test(product.yarnCount)
      ? [{ k: 'Título do fio', v: `Fio ${product.yarnCount}` }]
      : []),
    ...(product.weightGsm ? [{ k: 'Gramatura', v: `${product.weightGsm} g/m²` }] : []),
    ...(product.certifications ?? []).map(cert => ({ k: 'Certificação', v: cert, clay: true })),
    // Origem do produto (CDC, art. 31), das Configurações.
    ...(s.productOrigin?.trim() ? [{ k: 'Origem', v: s.productOrigin.trim() }] : []),
  ];
  const productTrusts = [
    s.productTrust1 || 'Entrega local em Blumenau em até 1h',
    s.productTrust2 || 'Frete para todo o Brasil com rastreio',
    s.productTrust3 || 'Pagamento PIX com confirmação imediata',
  ].filter(Boolean);

  // Dados estruturados (schema.org), pro Google mostrar preço, estoque e
  // estrelas de avaliação direto no resultado de busca (rich snippet) —
  // sem isso o Google só tem o título/descrição normal da página.
  const siteUrl = 'https://mikma.com.br';
  const productUrl = `${siteUrl}/produtos/${product.id}`;
  // Compras pausadas no painel: fora de estoque para o Google, como no feed
  // do Merchant Center (disponibilidade diferente entre os dois é reprovada).
  // Taxa do cartão: a mesma no preço da BuyBox e no do JSON-LD.
  const cardFees = publicCardFees(s);
  const sellable =
    sellableStock(
      product.id,
      product.variants.map(v => v.id),
      inventory,
    ) > 0 && !pauseNotice(s);

  const productJsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.description?.slice(0, 5000),
    // URLs absolutas: imagem relativa ("/hero-mikma.jpg") não vale pro Google.
    image: product.images.map(u => new URL(u, siteUrl).href),
    sku: product.id,
    category: product.category,
    brand: { '@type': 'Brand', name: 'Mikma Lençóis' },
    material: product.composition || DEFAULT_COMPOSITION,
    ...(s.productOrigin?.trim() ? { countryOfOrigin: s.productOrigin.trim() } : {}),
    offers: productOfferJsonLd({ url: productUrl, priceCents: product.price, cardFees, sellable }),
  };
  Object.assign(productJsonLd, reviewsJsonLd(reviews, reviewSummary));

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Início', item: siteUrl },
      { '@type': 'ListItem', position: 2, name: 'Produtos', item: `${siteUrl}/produtos` },
      ...(product.category
        ? [
            {
              '@type': 'ListItem',
              position: 3,
              name: product.category,
              item: `${siteUrl}/produtos?categoria=${encodeURIComponent(product.category)}`,
            },
          ]
        : []),
      { '@type': 'ListItem', position: product.category ? 4 : 3, name: product.name, item: productUrl },
    ],
  };

  return (
    <div>
      <TrackViewItem id={product.id} name={product.name} priceCents={product.price} category={product.category} />
      <JsonLd data={productJsonLd} />
      <JsonLd data={breadcrumbJsonLd} />
      <div className="border-mist border-b bg-warm/40">
        <div className="container-shop py-2.5">
          {/* Breadcrumb. Links com py-1.5: alvo de toque maior sem mudar a altura da faixa. */}
          <nav aria-label="Trilha">
            <ol className="scrollbar-none flex items-center gap-1.5 overflow-x-auto text-[11.5px] font-medium whitespace-nowrap text-faint">
              <li className="shrink-0">
                <Link
                  href="/"
                  className="relative inline-block py-1.5 transition-colors before:absolute before:inset-x-0 before:-inset-y-2 before:content-[''] hover:text-clay"
                >
                  Início
                </Link>
              </li>
              <li aria-hidden="true" className="mx-1 text-faint-l">
                /
              </li>
              <li className="shrink-0">
                <Link
                  href="/produtos"
                  className="relative inline-block py-1.5 transition-colors before:absolute before:inset-x-0 before:-inset-y-2 before:content-[''] hover:text-clay"
                >
                  Produtos
                </Link>
              </li>
              {product.category && (
                <>
                  <li aria-hidden="true" className="mx-1 text-faint-l">
                    /
                  </li>
                  <li className="shrink-0">
                    <Link
                      href={`/produtos?categoria=${encodeURIComponent(product.category)}`}
                      className="relative inline-block py-1.5 transition-colors before:absolute before:inset-x-0 before:-inset-y-2 before:content-[''] hover:text-clay"
                    >
                      {/* Só a primeira letra: "capitalize" virava "Jogos De Cama". */}
                      {product.category.charAt(0).toUpperCase() + product.category.slice(1)}
                    </Link>
                  </li>
                </>
              )}
              <li aria-hidden="true" className="mx-1 text-faint-l">
                /
              </li>
              <li aria-current="page" className="max-w-[200px] truncate text-mid">
                {product.name}
              </li>
            </ol>
          </nav>
        </div>
      </div>

      <div className="container-shop py-8 pb-28 sm:pb-16">
        <div className="grid grid-cols-1 items-start gap-8 md:grid-cols-[minmax(0,1fr)_320px] md:gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-12 xl:grid-cols-[minmax(0,1fr)_420px]">
          {/* Ordem: no celular foto → nome/compra → detalhes; no desktop foto
              e detalhes à esquerda, nome + compra fixos à direita. Antes o
              nome ficava embaixo da foto e a coluna de compra começava direto
              pelo preço, sem dizer o que estava à venda. */}
          <div className="min-w-0 md:col-start-1 md:row-start-1">
            <ProductGallery
              key={product.id}
              images={product.images}
              name={product.name}
              tag={product.tags?.[0]}
              productId={product.id}
            />
          </div>

          <div className="flex flex-col gap-5 md:sticky md:top-24 md:col-start-2 md:row-span-2 md:row-start-1">
            <div>
              {product.category && (
                <Link
                  href={`/produtos?categoria=${encodeURIComponent(product.category)}`}
                  className="eyebrow mb-2 inline-block text-clay transition-colors hover:text-ink"
                >
                  {product.category}
                </Link>
              )}
              <h1 className="font-display text-[1.75rem] leading-[1.1] font-normal text-ink sm:text-[2rem]">
                {product.name}
              </h1>
              {reviewSummary.count > 0 &&
                (() => {
                  const avg = reviewSummary.average;
                  return (
                    <a
                      href="#avaliacoes"
                      className="mt-2 inline-flex items-center gap-1.5 text-[13px] text-mid transition-colors hover:text-ink"
                    >
                      <span className="text-clay" aria-hidden="true">
                        ★
                      </span>
                      <span className="tabular-nums font-medium text-ink">
                        {avg.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                      </span>
                      <span className="underline decoration-mist-d underline-offset-4">
                        ({reviewSummary.count} {reviewSummary.count === 1 ? 'avaliação' : 'avaliações'})
                      </span>
                    </a>
                  );
                })()}
            </div>
            {product.category === 'Jogos de cama' && fronhaOptions.length > 0 ? (
              <BeddingSetBuyBox
                product={product}
                inventory={inventory}
                pixDiscountThresholdCents={s.pixDiscountThresholdCents ?? 0}
                pixDiscountPct={s.pixDiscountPct ?? 0}
                cardFees={cardFees}
                fronhaOptions={fronhaOptions}
                fronhaInventory={fronhaInventory}
                packageLines={packageLines}
                packageNote={sizeGuideNote}
              />
            ) : (
              <BuyBox
                product={product}
                inventory={inventory}
                pixDiscountThresholdCents={s.pixDiscountThresholdCents ?? 0}
                pixDiscountPct={s.pixDiscountPct ?? 0}
                cardFees={cardFees}
                packageLines={packageLines}
                packageNote={sizeGuideNote}
              />
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-8 md:col-start-1 md:row-start-2">
            {/* Detalhes: antes eram blocos soltos com larguras diferentes
                (texto 60ch, tabela e selos 520px, sanfona na coluna toda).
                Agora tudo segue a largura da coluna, com título de seção. */}
            {/* Cada bloco sobe ao entrar na tela, guiado pela rolagem (CSS
                .sd-rise). Sem suporte ou com movimento reduzido, fica parado. */}
            <div className="flex flex-col gap-9 lg:pt-4">
              <div className="sd-rise">
                <span className="eyebrow mb-3 block">Sobre o produto</span>
                {product.description && (
                  <p className="max-w-[62ch] text-[15px] leading-relaxed whitespace-pre-line text-ink/80">
                    {product.description}
                  </p>
                )}
              </div>

              {/* Selos, especificações e a sanfona formam uma pilha só, com
                  uma linha entre cada bloco (sem linha dupla). */}
              <div>
                {/* Três colunas só quando a própria coluna da página tem
                  espaço (container query): no tablet ela fica estreita ao
                  lado da compra e o texto quebrava uma palavra por linha. */}
                {productTrusts.length > 0 && (
                  <div className="@container">
                    <ul className="border border-mist grid divide-y divide-mist rounded-2xl bg-warm/30 @xl:grid-cols-3 @xl:divide-x @xl:divide-y-0">
                      {productTrusts.map((text, i) => (
                        <li
                          key={i}
                          className="sd-rise flex min-w-0 items-center gap-3 px-4 py-4 text-[13px] leading-snug text-mid @xl:px-5"
                        >
                          <span
                            aria-hidden="true"
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-clay/10 text-clay"
                          >
                            {i === 0 ? <TruckIcon /> : i === 1 ? <PackageIcon /> : <PixSealIcon />}
                          </span>
                          <span className="min-w-0 break-words">{text}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* ── Especificações ── */}
                {/* Tecido fixo: a loja só vende malha 100% algodão. Composição e
                  "tipo" vindos de cadastros antigos (percal, cetim…) não
                  aparecem mais. */}
                <div className="pt-8 first:pt-0">
                  <span className="eyebrow mb-3 block">Especificações do tecido</span>
                  {/* Duas colunas só com mais de uma linha: com uma, ela ocupava
                      meia largura e a divisória ficava desencontrada. */}
                  <dl className={`border-mist grid gap-x-10 border-t ${specRows.length > 1 ? 'sm:grid-cols-2' : ''}`}>
                    {specRows.map((row, i) => (
                      <div
                        key={i}
                        className="border-mist sd-rise flex items-baseline justify-between gap-4 border-b py-3"
                      >
                        <dt className="text-[12px] text-mid">{row.k}</dt>
                        <dd className={`text-right text-[13px] font-semibold ${row.clay ? 'text-clay' : 'text-ink'}`}>
                          {row.v}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <ProductReviews productId={product.id} initialReviews={reviews} initialSummary={reviewSummary} />

      {/* ── Produtos relacionados ── */}
      {related.length > 0 && (
        <section className="border-mist section-md border-t">
          <div className="container-shop">
            <div className="mb-10">
              <span className="eyebrow mb-3 block">Você também pode gostar</span>
              <h2 className="font-display text-3xl font-normal text-ink">
                {relatedSameCategory ? `Mais em ${product.category}` : 'Mais da Mikma'}
              </h2>
            </div>
            <ProductCarousel products={related} />
          </div>
        </section>
      )}
    </div>
  );
}
