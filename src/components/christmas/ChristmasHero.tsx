'use client';

import Image from 'next/image';
import Link from 'next/link';
import { snowBurst } from '@/lib/christmasBurst';

/**
 * Banner da home no modo natalino: a arte "Mikma de Natal" no alto, sobre o
 * mesmo rosa dela, e o texto embaixo, onde o fundo escurece para vinho (o
 * texto claro precisa de contraste). Tocar na arte solta uma rajada de neve.
 * theme-locked: o banner é igual nos temas claro e escuro.
 */
export function ChristmasHero({ subtitle }: { subtitle: string }) {
  return (
    <section className="natal-hero theme-locked relative isolate overflow-hidden">
      <div className="mx-auto max-w-[1180px] pt-4 sm:px-6 sm:pt-6">
        <button
          type="button"
          onClick={e => snowBurst(e.clientX, e.clientY)}
          className="natal-hero-art group relative block w-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
          aria-label="Mikma Lençóis de Natal. Toque para fazer nevar"
        >
          <Image
            src="/natal/mikma-natal.jpg"
            alt=""
            width={1254}
            height={710}
            priority
            fetchPriority="high"
            sizes="(min-width: 1180px) 1180px, 100vw"
            className="h-auto w-full transition-transform duration-700 ease-out group-hover:scale-[1.012] motion-reduce:transition-none"
          />
        </button>
      </div>

      <div className="container-shop relative pt-2 pb-14 text-center sm:pt-4 sm:pb-20">
        <p className="natal-pill mx-auto inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[12px] font-semibold tracking-[0.08em] text-white uppercase">
          <span aria-hidden="true" className="natal-twinkle">✦</span>
          {/* A contagem fica na faixa do topo, em todas as páginas. */}
          <span>Natal Mikma</span>
          <span aria-hidden="true" className="natal-twinkle [animation-delay:1.1s]">✦</span>
        </p>

        <h1 className="font-display mx-auto mt-5 max-w-[18ch] text-[clamp(2.4rem,6.4vw,5rem)] leading-[1.02] font-normal tracking-[-0.02em] [text-wrap:balance] text-white sm:mt-7">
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
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
              <rect x="3" y="8" width="18" height="4" rx="1" /><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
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
