'use client';

import type { StoreSettings } from '@/lib/store-settings';

/**
 * Espelha o markup real de src/components/layout/Header.tsx (topbar)
 * + src/app/(shop)/page.tsx (seção Hero). Mantenha em sincronia se o
 * site real mudar, é só um preview visual, sem lógica de carrinho/auth.
 */
export function HeroPreview({ s }: { s: StoreSettings }) {
  const city = s.storeCity?.split(',')[0] || 'Blumenau';
  const heroLine1 = s.heroLine1 || 'O conforto';
  const heroLine2 = s.heroLine2 || 'que acompanha';
  const heroLine3 = s.heroLine3 || 'seus sonhos.';
  const heroSubtitle = s.heroSubtitle || `Direto da nossa fábrica em ${city} para a sua cama, sem intermediários.`;
  const trustItems = [s.heroTrust1, s.heroTrust2, s.heroTrust3, s.heroTrust4].filter(Boolean);

  return (
    <div>
      {/* Topbar */}
      {s.topbarText && (
        <div className="bg-ink py-2 text-center text-[10px] font-medium tracking-[0.22em] text-paper/55 uppercase">
          {s.topbarText}
        </div>
      )}

      {/* Mini header fake, só pra dar contexto visual, sem navegação real */}
      <div className="bg-white flex h-[60px] items-center border-b border-[#E4DED5] px-6 dark:bg-warm">
        <div className="h-6 w-28 rounded-sm bg-ink/10" />
        <div className="flex-1" />
        <div className="flex items-center gap-4">
          <div className="h-3 w-14 rounded-sm bg-ink/10" />
          <div className="h-3 w-10 rounded-sm bg-ink/10" />
        </div>
      </div>

      {/* Hero */}
      <section className="border-mist bg-paper relative overflow-hidden border-b">
        <div className="relative px-6 pt-12 pb-10 sm:px-10 sm:pt-16 sm:pb-14">
          <p className="mb-8 font-mono text-[10px] tracking-[0.22em] text-faint uppercase sm:mb-10 sm:text-[11px]">
            {city}, SC · Fábrica própria · {new Date().getFullYear()}
          </p>

          <h1
            className="font-display text-[clamp(2.2rem,7vw,4.5rem)] leading-[0.96] font-normal tracking-[-0.025em] text-ink"
          >
            <span className="block">{heroLine1}</span>
            <span className="block text-mid italic">{heroLine2}</span>
            <span className="block">{heroLine3}</span>
          </h1>

          <div className="mt-8 flex flex-col justify-between gap-6 sm:mt-10 sm:flex-row sm:items-end">
            <p className="max-w-[38ch] text-[14px] leading-relaxed font-light text-mid">
              {heroSubtitle}
            </p>
            <div className="flex shrink-0 items-center gap-4">
              <span className="inline-flex h-10 items-center justify-center bg-ink px-5 text-[12px] font-medium tracking-[0.05em] text-paper">
                Ver produtos
              </span>
              <span className="border-b border-faint-l pb-px text-[12px] text-faint">
                Sobre nós
              </span>
            </div>
          </div>

          {trustItems.length > 0 && (
            <div className="border-mist mt-8 flex flex-wrap gap-x-6 gap-y-1.5 border-t pt-6">
              {trustItems.map((t, i) => (
                <span key={i} className="font-mono text-[10px] tracking-[0.08em] text-faint">
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

/** Espelha a seção de produtos em destaque (título + link), só o cabeçalho, sem produtos reais */
export function FeaturedPreview({ s }: { s: StoreSettings }) {
  return (
    <section className="bg-paper">
      <div className="flex items-baseline justify-between gap-6 px-6 pt-10 pb-6 sm:px-10 sm:pt-14">
        <h2 className="font-display text-xl font-normal text-ink sm:text-2xl">
          {s.featuredTitle || 'Destaques'}
        </h2>
        <span className="border-b border-transparent pb-px font-mono text-[10px] tracking-[0.14em] text-faint uppercase">
          Ver todos
        </span>
      </div>
      <div className="px-6 pb-14 sm:px-10">
        <div className="border border-mist grid grid-cols-2 gap-px bg-mist sm:grid-cols-4">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="bg-white flex aspect-[3/4] items-center justify-center dark:bg-warm">
              <span className="font-display text-3xl text-mist">M</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Espelha a seção escura final (CTA) da homepage */
export function CtaPreview({ s }: { s: StoreSettings }) {
  const city = s.storeCity?.split(',')[0] || 'Blumenau';
  const ctaLine1 = s.ctaSloganLine1 || `Feito em ${city}.`;
  const ctaLine2 = s.ctaSloganLine2 || 'Dorme bem.';
  const ctaBtn1 = s.ctaBtn1 || 'Comprar agora';
  const ctaBtn2 = s.ctaBtn2 || 'Nossa história';

  return (
    <section className="bg-ink">
      <div className="px-6 py-12 sm:px-10 sm:py-16">
        <p className="mb-6 font-mono text-[9px] tracking-[0.28em] text-mid uppercase">
          {city} · Est. {s.foundedYear || ''}
        </p>
        <h2
          className="font-display mb-7 max-w-2xl text-[clamp(1.6rem,4.5vw,3rem)] leading-[1.04] font-normal tracking-[-0.02em] text-paper"
        >
          {ctaLine1}<br /><em className="text-clay-d not-italic">{ctaLine2}</em>
        </h2>
        <div className="flex flex-col gap-3 sm:flex-row">
          <span className="inline-flex h-10 items-center justify-center bg-mid px-5 text-[12px] font-medium tracking-[0.05em] text-paper">
            {ctaBtn1}
          </span>
          <span className="border inline-flex h-10 items-center justify-center border-paper/15 px-5 text-[12px] font-medium text-paper/50">
            {ctaBtn2}
          </span>
        </div>
      </div>
    </section>
  );
}
