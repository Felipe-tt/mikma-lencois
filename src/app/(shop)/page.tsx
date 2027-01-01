import type { Metadata } from 'next';
import { cacheLife, cacheTag } from 'next/cache';
import Image from 'next/image';
import Link from 'next/link';

import { SnowDrift } from '@/components/christmas/ChristmasDecor';
import { ChristmasHero } from '@/components/christmas/ChristmasHero';
import { YearEnd } from '@/components/christmas/YearEnd';
import { ProductCard } from '@/components/product/ProductCard';
import { IconClock, IconShield, IconTruck, IconArrowRightShort } from '@/components/ui/Icon';
import { getCatalog } from '@/lib/catalog/catalog';
import { pickFeatured } from '@/lib/catalog/featuredPicks';
import { parseHolidayHours } from '@/lib/content/businessHours';
import { storeWhatsapp } from '@/lib/content/whatsapp';
import { pauseNotice } from '@/lib/settings/salesPause';
import { getStoreSettings } from '@/lib/settings/settings';
import type { Product } from '@/types';

const RETRY_SOON = { stale: 30, revalidate: 60, expire: 300 };

// Prerender parcial: a página sai pronta do cache; o catálogo e as
// configurações vêm de funções 'use cache' que o painel limpa ao salvar.
async function getHomeData(): Promise<{ products: Product[]; categories: string[] }> {
  'use cache';
  cacheTag('products');
  try {
    const all = await getCatalog();
    // Catálogo vazio é falha de leitura (lib/catalog/catalog): guardar por uma
    // hora deixava a home sem produto esse tempo todo. Tenta de novo logo.
    if (all.length === 0) {
      cacheLife(RETRY_SOON);
      return { products: [], categories: [] };
    }
    // A escolha da semana depende da data: em cache por hora (e limpa quando
    // um produto é salvo), a virada da semana aparece sozinha.
    cacheLife({ stale: 300, revalidate: 3600, expire: 86_400 });
    // Mesma ordem das abas do catálogo: jogo, lençol, fronha, depois o resto.
    const order = ['Jogos de cama', 'Lençóis', 'Fronhas'];
    const rank = (c: string) => (order.includes(c) ? order.indexOf(c) : 99);
    const categories = Array.from(new Set(all.map(p => p.category).filter(Boolean))).sort(
      (a, b) => rank(a) - rank(b) || a.localeCompare(b),
    );
    // Variadas (categorias, tamanhos) e trocadas a cada semana, ver lib/catalog/featuredPicks.
    return { products: pickFeatured(all, 8), categories };
  } catch {
    cacheLife(RETRY_SOON);
    return { products: [], categories: [] };
  }
}

// Endereço oficial do site: a home é a página principal da loja no Google.
export const metadata: Metadata = { alternates: { canonical: '/' } };

export default async function HomePage() {
  const [{ products, categories }, s] = await Promise.all([getHomeData(), getStoreSettings()]);

  const city = s.storeCity?.split(',')[0] || 'Blumenau';

  // Hero lines, fallback vazio para forçar admin a preencher nas configs
  const heroLine1 = s.heroLine1 || 'O conforto';
  const heroLine2 = s.heroLine2 || 'que acompanha';
  const heroLine3 = s.heroLine3 || 'seus sonhos.';
  const heroSubtitle = s.heroSubtitle || `Direto da nossa fábrica em ${city} para a sua cama, sem intermediários.`;
  const trustItems = [
    s.heroTrust1 || `Em ${city}, chega cerca de 1h depois de sair da loja`,
    s.heroTrust2 || 'Frete para todo o Brasil',
    s.heroTrust3 || 'PIX ou cartão',
    s.heroTrust4 || 'Qualidade direto de fábrica',
  ].filter(Boolean);
  const ctaLine1 = s.ctaSloganLine1 || `Feito em ${city}.`;
  const ctaLine2 = s.ctaSloganLine2 || 'Dorme bem.';
  const ctaBtn1 = s.ctaBtn1 || 'Comprar agora';
  const ctaBtn2 = s.ctaBtn2 || 'Nossa história';
  const xmas = s.christmasMode;
  const holiday = parseHolidayHours(s.holidayHours);
  const showHoliday = holiday.on && Object.keys(holiday.days).length > 0;

  return (
    <>
      {xmas ? (
        <ChristmasHero subtitle={heroSubtitle} />
      ) : (
        <>
          {/* ═══════════════════════════════════════════════════════════
          HERO: a foto do quarto em tela cheia, texto claro por cima.
          Antes a foto ficava com 22% de opacidade atrás de um texto escuro
          (bege sobre bege, a placa "Mikma" da parede brigava com o título).
          theme-locked: o hero é sempre escuro com texto claro, nos dois temas.
      ═══════════════════════════════════════════════════════════ */}
          <section className="theme-locked relative isolate overflow-hidden bg-ink">
            <Image
              src="/hero-mikma.jpg"
              alt="Quarto com cama arrumada com lençóis claros e a placa Mikma Lençóis na parede"
              fill
              priority
              // É o maior elemento da primeira tela (o LCP do Google): sem isso
              // o navegador baixava com prioridade baixa, junto das fotos dos
              // produtos que ficam abaixo da dobra.
              fetchPriority="high"
              sizes="100vw"
              className="-z-10 object-cover object-[51%_35%] sm:object-[55%_40%] amplo:object-[55%_14%]"
            />
            {/* Escurece de baixo pra cima (e da esquerda no computador) só onde
            fica o texto; o meio da foto continua luminoso. */}
            <div
              aria-hidden="true"
              className="absolute inset-0 -z-10 bg-gradient-to-t from-ink/90 via-ink/40 to-ink/5 sm:bg-gradient-to-r sm:from-ink/80 sm:via-ink/35 sm:to-transparent"
            />
            <div
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 -z-10 hidden h-1/2 bg-gradient-to-t from-ink/60 to-transparent sm:block"
            />

            <div className="container-shop flex min-h-[calc(86svh-56px)] flex-col justify-end pt-32 pb-10 sm:min-h-[min(calc(92vh-60px),880px)] sm:pb-16 amplo:min-h-[min(calc(92vh-60px),1240px)] amplo:pb-24">
              {/* O que a loja vende, antes do título: a frase grande fala de
                  conforto e, no celular, era a única coisa na primeira tela. */}
              <p className="mb-5 text-[14px] font-medium text-paper/85 sm:mb-7 sm:text-[15px]">
                Lençóis de malha 100% algodão · {city}, SC
              </p>

              <h1 className="font-display max-w-[14ch] text-[clamp(3rem,8.2vw,7.25rem)] leading-[0.98] font-normal tracking-[-0.02em] [text-wrap:balance] text-paper amplo:text-[min(4.6vw,9.5rem)]">
                <span className="block">{heroLine1}</span>
                <span className="block text-[#EBC9A6] italic">{heroLine2}</span>
                <span className="block">{heroLine3}</span>
              </h1>

              <div className="mt-7 flex flex-col gap-6 sm:mt-10 sm:flex-row sm:items-center sm:gap-10">
                <p className="max-w-[36ch] text-[15.5px] leading-relaxed text-pretty text-paper/85 sm:text-[17px]">
                  {heroSubtitle}
                </p>
                <div className="flex shrink-0 items-center gap-6">
                  <Link
                    href="/produtos"
                    prefetch
                    className="bg-paper inline-flex h-12 items-center justify-center gap-2 rounded-full px-7 text-[14px] font-semibold text-ink transition-[background-color,scale] duration-200 hover:bg-warm active:scale-[0.98]"
                  >
                    Ver produtos
                    <IconArrowRightShort size={15} strokeWidth={2} />
                  </Link>
                  <Link
                    href="/sobre"
                    className="relative border-b border-paper/40 pb-0.5 text-[14px] font-medium text-paper/85 transition-colors duration-200 before:absolute before:inset-x-0 before:-inset-y-3 before:content-[''] hover:border-paper hover:text-paper"
                  >
                    Nossa fábrica
                  </Link>
                </div>
              </div>
            </div>
          </section>
        </>
      )}

      {/* Faixa de confiança logo abaixo da foto, sobre o fundo da página. */}
      <section aria-label="Vantagens" className="border-mist bg-paper border-b">
        <div className="container-shop">
          {trustItems.length > 0 && (
            <div className="py-5 sm:py-6">
              {/* Celular: grade 2x2 alinhada (antes quebrava linha no meio). */}
              {/* Computador: colunas iguais na largura toda (antes sobrava um terço vazio à direita). */}
              <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none sm:gap-0">
                {trustItems.map((t, i) => (
                  <div
                    key={t}
                    className="flex min-w-0 items-center sm:justify-center sm:border-l sm:border-faint-l sm:px-4 sm:first:border-l-0"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="shrink-0 text-mid">
                        {i === 0 && <IconClock size={15} strokeWidth={1.6} />}
                        {i === 1 && <IconTruck size={15} strokeWidth={1.6} />}
                        {i === 2 && (
                          <svg
                            aria-hidden="true"
                            width="15"
                            height="15"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <rect x="2" y="5" width="20" height="14" rx="2" />
                            <line x1="2" y1="10" x2="22" y2="10" />
                          </svg>
                        )}
                        {i === 3 && <IconShield size={15} strokeWidth={1.6} />}
                      </span>
                      <span className="text-[12px] leading-snug font-medium tracking-[0.02em] text-ink/80">{t}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Horário de fim de ano: um aviso curto, como bilhete na porta da loja. */}
      {showHoliday && (
        <YearEnd
          businessHours={s.businessHours}
          holidayHours={s.holidayHours}
          timeZone={s.businessHoursTimezone}
          whatsappHref={storeWhatsapp(s)}
          salesPaused={!!pauseNotice(s)}
        />
      )}

      {/* ═══════════════════════════════════════════════════════════
          PRODUTOS, imediatamente após o hero
          Sem seção intermediária. O produto fala por si.
      ═══════════════════════════════════════════════════════════ */}
      <section className="bg-paper">
        {/* Header da seção, minimal */}
        <div className="container-shop flex items-end justify-between gap-6 pt-14 pb-7 sm:pt-20">
          <h2 className="font-display text-[1.85rem] leading-[1.05] font-normal tracking-[-0.015em] text-ink sm:text-[2.75rem]">
            {xmas ? 'Presentes de Natal' : s.featuredTitle || 'Destaques'}
          </h2>
          <Link
            href="/produtos"
            prefetch
            className="relative mb-1 shrink-0 text-[13px] font-medium whitespace-nowrap text-mid underline decoration-mist-d underline-offset-4 transition-colors duration-150 before:absolute before:inset-x-0 before:-inset-y-3 before:content-[''] hover:text-ink hover:decoration-ink"
          >
            {/* Link comum, em letra normal: o rótulo cinza em caixa alta
                espaçada tinha pouco contraste e parecia enfeite. */}
            Ver todos
          </Link>
        </div>

        {/* Categorias, se existirem */}
        {categories.length > 1 && (
          <div className="container-shop scrollbar-none flex gap-2 overflow-x-auto pb-8 sm:flex-wrap sm:pb-10">
            {categories.map(cat => (
              <Link
                key={cat}
                href={`/produtos?categoria=${encodeURIComponent(cat)}`}
                className="border inline-flex h-11 shrink-0 items-center rounded-full border-mist-d px-4 text-[13px] text-mid transition-[border-color,color,scale] duration-150 hover:border-ink hover:text-ink active:scale-[0.97] sm:h-10"
              >
                {cat.charAt(0).toUpperCase() + cat.slice(1).toLowerCase()}
              </Link>
            ))}
          </div>
        )}

        {/* Grid */}
        <div className="container-shop pb-20">
          {products.length === 0 ? (
            <div className="border border-mist rounded-3xl py-20 text-center">
              <p className="font-display text-2xl font-normal text-faint">Nenhum produto cadastrado ainda.</p>
            </div>
          ) : (
            /* Mesma grade da página de produtos: o cartão é arredondado e tem
               fundo próprio (a grade antiga, de linhas de 1px sobre fundo
               bege, espremia os cartões e encavalava as cores no preço). */
            /* Sem priority: a grade fica abaixo da dobra (o hero ocupa a
               primeira tela) e quatro fotos pré-carregadas com prioridade
               alta disputavam a banda com a foto do hero, que é o LCP.
               São 4 ou 8: com 3 por linha sobrava um sozinho no tablet. */
            <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-5 sm:gap-y-9 md:grid-cols-4">
              {products.map(p => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          )}
          <div className="mt-10 text-center sm:hidden">
            <Link
              href="/produtos"
              prefetch
              className="border inline-flex h-12 items-center justify-center rounded-full border-ink px-7 text-[13px] font-medium text-ink transition-[background-color,color,scale] duration-200 hover:bg-ink hover:text-paper active:scale-[0.98]"
            >
              Ver todos os produtos
            </Link>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════
          PROPOSTA, uma frase e dois botões. Sem stats, sem grade.
          Fundo escuro como ponto final da página.
      ═══════════════════════════════════════════════════════════ */}
      <section className="border-mist relative border-t bg-warm">
        {xmas && <SnowDrift />}
        {/* Centralizado: alinhado à esquerda sobrava metade da faixa vazia. */}
        <div className="container-shop py-14 text-center sm:py-20">
          <p className="mb-6 text-[14px] font-medium text-faint">
            {s.foundedYear ? `${city} · Desde ${s.foundedYear}` : `${city} · Fábrica própria`}
          </p>
          <h2 className="font-display mx-auto mb-8 max-w-2xl text-[clamp(2.4rem,5.5vw,4.5rem)] leading-[1.04] font-normal tracking-[-0.02em] text-ink sm:mb-10">
            {xmas ? (
              <>
                Feliz Natal
                <br />
                <em className="text-clay">da família Mikma.</em>
              </>
            ) : (
              <>
                {ctaLine1}
                <br />
                <em className="text-clay">{ctaLine2}</em>
              </>
            )}
          </h2>
          <div className="flex flex-col gap-4 sm:flex-row sm:justify-center">
            <Link
              href="/produtos"
              prefetch
              className="inline-flex h-12 items-center justify-center rounded-full bg-ink px-7 text-[14px] font-semibold text-paper transition-[background-color,scale] duration-200 hover:bg-clay active:scale-[0.98]"
            >
              {xmas ? 'Escolher presentes' : ctaBtn1}
            </Link>
            <Link
              href="/sobre"
              className="border inline-flex h-12 items-center justify-center rounded-full border-ink/20 px-7 text-[14px] font-medium text-ink transition-[background-color,border-color,scale] duration-200 hover:border-ink/50 hover:bg-paper active:scale-[0.98]"
            >
              {ctaBtn2}
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
