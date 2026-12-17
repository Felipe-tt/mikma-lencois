import Image from 'next/image';
import Link from 'next/link';
import { getStoreSettings } from '@/lib/settings';
import { BrandLogo } from '@/components/BrandLogo';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Página não encontrada',
  robots: { index: false, follow: true },
};

// Fica fora do layout da loja (sem header/rodapé), então traz o próprio
// logo pra pessoa ter por onde voltar. A lua grande e apagada no fundo é
// a mesma do login/cadastro, centralizada atrás do texto.
export default async function NotFound() {
  const s = await getStoreSettings();

  return (
    <div className="bg-paper relative flex min-h-screen flex-col overflow-hidden">
      <Image
        src="/logo-moon-transparent.png"
        alt=""
        width={400}
        height={400}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 h-auto w-[86vw] max-w-[560px] -translate-x-1/2 -translate-y-1/2 object-contain opacity-[0.06] select-none dark:opacity-[0.05]"
      />

      <header className="container-shop relative z-10 pt-8 sm:pt-10">
        <Link href="/" aria-label="Página inicial" className="inline-block">
          <BrandLogo alt="Mikma" className="h-8 w-auto object-contain" />
        </Link>
      </header>

      <main className="relative z-10 flex flex-1 animate-fade-up flex-col items-center justify-center px-6 py-16 text-center">
        <p className="mb-7 flex items-center gap-3 text-[10px] font-semibold tracking-[0.26em] text-faint uppercase">
          <span className="h-px w-8 bg-clay/60" aria-hidden="true" />
          Erro 404
          <span className="h-px w-8 bg-clay/60" aria-hidden="true" />
        </p>
        <h1 className="font-display text-[clamp(3.4rem,10vw,7.5rem)] leading-[0.95] font-normal tracking-[-0.02em] text-ink">
          Ops, <em className="text-clay">sumiu.</em>
        </h1>
        <p className="mt-6 mb-10 max-w-[34ch] text-[15px] leading-relaxed text-balance text-mid">
          A página que você procura não existe ou foi movida.
        </p>
        <div className="flex flex-col items-center gap-5 sm:flex-row">
          <Link href="/produtos" className="btn-primary px-8 py-3.5 text-[13px]">
            Ver produtos
          </Link>
          <Link
            href="/"
            className="relative border-b border-mist-d pb-px text-[13px] text-mid transition-colors after:absolute after:-inset-x-2 after:-inset-y-3 hover:border-ink hover:text-ink"
          >
            Voltar ao início
          </Link>
        </div>
      </main>

      <footer className="relative z-10 pb-8 text-center text-[10px] font-semibold tracking-[0.2em] text-faint uppercase">
        {s.storeName || 'Mikma Lençóis'} · {s.storeCity || 'Blumenau, SC'}
      </footer>
    </div>
  );
}
