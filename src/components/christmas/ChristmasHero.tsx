import Image from 'next/image';
import Link from 'next/link';

import { BannerSnow } from './BannerSnow';
import { CrossStitch } from './ChristmasDecor';

/**
 * Banner da home no modo natalino: a arte "Mikma de Natal" fica de fundo,
 * escurecida e bem apagada, e o texto vai por cima dela (uma tela só, sem
 * a arte empurrando o texto para baixo).
 * theme-locked: o banner é igual nos temas claro e escuro.
 */
export function ChristmasHero({ subtitle }: { subtitle: string }) {
  return (
    <section className="natal-hero theme-locked relative isolate overflow-hidden">
      <Image
        src="/natal/mikma-natal.jpg"
        alt=""
        fill
        priority
        fetchPriority="high"
        // A foto fica com 20% de opacidade atrás de um véu: metade da
        // resolução e qualidade 40 não aparecem e deixam o arquivo com
        // cerca de um quarto do tamanho. Ela é o LCP da home no celular.
        quality={40}
        sizes="50vw"
        className="-z-20 object-cover object-[50%_45%] opacity-20"
      />
      <div aria-hidden="true" className="natal-hero-veil absolute inset-0 -z-10" />
      {/* Por cima da arte e atrás do texto: a neve nunca passa na frente das letras. */}
      <BannerSnow />

      <div className="container-shop flex min-h-[clamp(440px,68vh,640px)] flex-col items-center justify-center py-16 text-center sm:py-20">
        {/* Um pinheirinho bordado em ponto-cruz em cima do selo de sempre. */}
        <CrossStitch desenho="pinheiro" className="mb-3 h-[26px] w-[26px] text-[#FFD9A8]/90" />
        <p className="text-[11px] font-medium tracking-[0.24em] text-white/75 uppercase">Natal Mikma</p>

        <h1 className="font-display mx-auto mt-5 max-w-[18ch] text-[clamp(2.4rem,6.4vw,5rem)] leading-[1.02] font-normal tracking-[-0.02em] [text-wrap:balance] text-white [text-shadow:0_2px_24px_rgb(0_0_0/0.35)] sm:mt-7">
          O presente mais gostoso <em className="text-[#FFD9A8]">é uma noite bem dormida.</em>
        </h1>

        <p className="mx-auto mt-5 max-w-[44ch] text-[15.5px] leading-relaxed text-pretty text-white/85 sm:text-[17px]">
          {subtitle}
        </p>

        <div className="mt-8 flex flex-col items-center justify-center gap-4 sm:flex-row sm:gap-6">
          <Link
            href="/produtos"
            className="bg-white inline-flex h-12 items-center justify-center gap-2 rounded-full px-7 text-[14px] font-semibold text-[#7A1F2B] shadow-[0_10px_30px_-10px_rgb(0_0_0/0.5)] transition-[background-color,transform] duration-200 hover:bg-[#FFF3E6] active:scale-[0.98]"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
            >
              <rect x="3" y="8" width="18" height="4" rx="1" />
              <path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
              <path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" />
            </svg>
            Escolher presentes
          </Link>
          <Link
            href="/sobre"
            className="relative border-b border-white/40 pb-0.5 text-[14px] font-medium text-white/90 transition-colors duration-200 before:absolute before:inset-x-0 before:-inset-y-3 before:content-[''] hover:border-white hover:text-white"
          >
            Nossa fábrica
          </Link>
        </div>
      </div>
    </section>
  );
}
