import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { BeddingSetBuyBox } from '@/components/product/BeddingSetBuyBox';
import { BuyBox } from '@/components/product/BuyBox';
import { FavoriteButton } from '@/components/product/FavoriteButton';
import { ProductCarousel } from '@/components/product/ProductCarousel';
import { ProductGallery } from '@/components/product/ProductGallery';
import { ProductReviews } from '@/components/product/ProductReviews';
import { ShareButton } from '@/components/product/ShareButton';
import { TrackViewItem } from '@/components/product/TrackViewItem';
import { PackageIcon, PixSealIcon, TruckIcon } from '@/components/product/TrustIcons';
import { JsonLd } from '@/components/seo/JsonLd';
import { getCatalog } from '@/lib/catalog/catalog';
import { measuresNote } from '@/lib/catalog/measures';
import { FABRIC_LABEL, DEFAULT_COMPOSITION, SIZE_LABEL } from '@/lib/catalog/productOptions';
import { productOfferJsonLd, reviewsJsonLd, sellableStock, shareMeta } from '@/lib/content/seo';
import { publicCardFees } from '@/lib/payments/gatewayFees';
import { pauseNotice } from '@/lib/settings/salesPause';
import { getStoreSettings } from '@/lib/settings/settings';
import { linesForProduct, packageContents, parseTable } from '@/lib/shipping/packageContents';

import { getProductPage } from './productPageData';

interface Props {
  params: Promise<{ slug: string }>;
}

// Página de cada produto ativo pronta no build, servida do cache (ISR) e
// refeita quando o painel ou uma venda limpa as tags dela (getProductPage).
// Antes toda visita que passava da Cloudflare montava a página de novo: o
// Lighthouse media ~900 ms só de resposta do servidor. Produto criado depois do deploy sai
// como antes (esqueleto e conteúdo em seguida). Build sem acesso ao banco
// (catálogo vazio): um id inválido, que vira 404 sem ler o banco, só para
// o Next validar a rota.
export async function generateStaticParams(): Promise<Array<{ slug: string }>> {
  const ids = (await getCatalog()).map(p => ({ slug: p.id }));
  return ids.length ? ids : [{ slug: '__sem-produtos__' }];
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
  const { product, inventory, reviews, reviewSummary, fronhaOptions, fronhaInventory } = data;
  // Quem está num Queen quer ver outros Queen primeiro: antes vinham na
  // ordem do banco, e o Casal ou o King apareciam na frente. A categoria
  // continua vindo antes do tamanho (os de outra categoria só completam).
  const sizes = new Set(product.variants.map(v => v.size));
  const fit = (p: (typeof data.related)[number]) =>
    (p.category === product.category ? 2 : 0) + ((p.variants ?? []).some(v => sizes.has(v.size)) ? 1 : 0);
  const related = [...data.related].sort((a, b) => fit(b) - fit(a));
  const relatedSameCategory = related.every(p => p.category === product.category);

  // Size guide data from settings
  const sizeTable = parseTable(s.sizeGuideColumns, s.sizeGuideRows);
  const packageLines = linesForProduct(packageContents(sizeTable.columns, sizeTable.rows), {
    category: product.category,
    sizes: [...new Set(product.variants.map(v => SIZE_LABEL[v.size] ?? v.size))],
    fronhaCount: product.fronhaCount,
  });
  const sizeGuideNote = measuresNote(s.sizeGuideNote);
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
    s.productTrust1 || 'Entrega local em Blumenau: cerca de 1h depois de sair da loja',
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
    offers: productOfferJsonLd({
      url: productUrl,
      priceCents: product.price,
      cardFees,
      sellable,
      now: new Date(data.readAt),
    }),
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
                  prefetch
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
                      prefetch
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
        <div className="grid grid-cols-1 items-start gap-8 md:grid-cols-[minmax(0,1fr)_320px] md:grid-rows-[auto_1fr] md:gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-12 xl:grid-cols-[minmax(0,1fr)_420px] imenso:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_440px]">
          {/* Ultrawide: três colunas (foto, detalhes, compra). A foto não
              passa da altura da tela e os detalhes ficam à vista. */}
          {/* A sobra de altura da compra vai toda para a linha dos detalhes:
              dividida, abria um buraco embaixo da foto no tablet. */}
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

          {/* Tela baixa (tablet deitado, notebook): a compra é mais alta que a
              janela. Presa por baixo, ela rola até os botões e para ali; presa
              por cima, eles só apareciam no fim da página. */}
          <div className="flex flex-col gap-5 md:sticky md:top-24 md:col-start-2 md:row-span-2 md:row-start-1 imenso:col-start-3 md:[@media(max-height:860px)]:top-auto md:[@media(max-height:860px)]:bottom-4 md:[@media(max-height:860px)]:min-h-[calc(100dvh-7rem)] md:[@media(max-height:860px)]:self-end">
            <div>
              {product.category && (
                <Link
                  href={`/produtos?categoria=${encodeURIComponent(product.category)}`}
                  className="eyebrow mb-2 inline-block text-clay transition-colors hover:text-ink"
                >
                  {product.category}
                </Link>
              )}
              {/* Favoritar e compartilhar ao lado do nome, alinhados à primeira linha. */}
              <div className="flex items-start justify-between gap-2">
                <h1 className="font-display min-w-0 text-[1.75rem] leading-[1.1] font-normal text-ink sm:text-[2rem]">
                  {product.name}
                </h1>
                <div className="-mt-1.5 -mr-2.5 flex">
                  <FavoriteButton productId={product.id} />
                  <ShareButton path={`/produtos/${product.id}`} title={product.name} />
                </div>
              </div>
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

          <div className="flex min-w-0 flex-col gap-8 md:col-start-1 md:row-start-2 imenso:col-start-2 imenso:row-start-1">
            {/* Detalhes: antes eram blocos soltos com larguras diferentes
                (texto 60ch, tabela e selos 520px, sanfona na coluna toda).
                Agora tudo segue a largura da coluna, com título de seção. */}
            <div className="flex flex-col gap-9 lg:pt-4 imenso:pt-0">
              <div>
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
                          className="flex min-w-0 items-center gap-3 px-4 py-4 text-[13px] leading-snug text-mid @xl:px-5"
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
                  <dl
                    className={`border-mist grid gap-x-10 border-t ${specRows.length > 1 ? 'sm:grid-cols-2 imenso:grid-cols-1' : ''}`}
                  >
                    {specRows.map((row, i) => (
                      <div key={i} className="border-mist flex items-baseline justify-between gap-4 border-b py-3">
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
