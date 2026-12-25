import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';

import { BrandLogo } from '@/components/BrandLogo';
import { NotFoundSearch } from '@/components/NotFoundSearch';
import { getStoreSettings } from '@/lib/settings/settings';

export const metadata: Metadata = {
  title: 'Página não encontrada',
  robots: { index: false, follow: true },
};

// No endereço que não existe, fica fora do layout da loja (sem header/
// rodapé), então traz o próprio logo pra pessoa ter por onde voltar. Mas o
// produto que não existe (/produtos/xyz) cai aqui dentro da loja: aí o logo
// e o rodapé próprios somem (já tem os da loja; antes eram dois logos, um
// embaixo do outro) e a altura é a de uma página, não a da tela inteira. A lua grande e apagada no fundo é
// a mesma do login/cadastro, centralizada atrás do texto.
export default async function NotFound() {
  const s = await getStoreSettings();

  return (
    <div className="bg-paper relative flex min-h-screen flex-col overflow-hidden [body:has(#conteudo)_&]:min-h-[70vh]">
      <Image
        src="/logo-moon-transparent.png"
        alt=""
        width={400}
        height={400}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 h-auto w-[86vw] max-w-[560px] -translate-x-1/2 -translate-y-1/2 object-contain opacity-[0.06] select-none dark:opacity-[0.05]"
      />

      <header className="container-shop relative z-10 pt-8 sm:pt-10 [body:has(#conteudo)_&]:hidden">
        <Link href="/" aria-label="Página inicial" className="inline-block">
          <BrandLogo alt="Mikma" className="h-8 w-auto object-contain" />
        </Link>
      </header>

      <div className="relative z-10 flex flex-1 animate-fade-up flex-col items-center justify-center px-6 py-16 text-center">
        <h1 className="font-display text-[clamp(3.4rem,10vw,7.5rem)] leading-[0.95] font-normal tracking-[-0.02em] text-ink">
          Ops, <em className="text-clay">sumiu.</em>
        </h1>
        {/* Sem o "ERRO 404" em caixa alta com tracinhos: o título já diz.
            O texto conta o motivo provável e a busca vem pronta. */}
        <p className="mt-6 mb-8 max-w-[34ch] text-[15px] leading-relaxed text-balance text-mid">
          Esse endereço não leva a nenhuma página. Pode ser um link antigo ou um produto que saiu de linha.
        </p>
        <NotFoundSearch />
        <div className="mt-6 flex items-center gap-6">
          <Link
            href="/produtos"
            className="relative border-b border-mist-d pb-px text-[13px] text-mid transition-colors after:absolute after:-inset-x-2 after:-inset-y-3 hover:border-ink hover:text-ink"
          >
            Ver todos os produtos
          </Link>
          <Link
            href="/"
            className="relative border-b border-mist-d pb-px text-[13px] text-mid transition-colors after:absolute after:-inset-x-2 after:-inset-y-3 hover:border-ink hover:text-ink"
          >
            Voltar ao início
          </Link>
        </div>
      </div>

      <footer className="relative z-10 pb-8 text-center text-[12px] text-faint [body:has(#conteudo)_&]:hidden">
        {s.storeName || 'Mikma Lençóis'} · {s.storeCity || 'Blumenau, SC'}
      </footer>
    </div>
  );
}
