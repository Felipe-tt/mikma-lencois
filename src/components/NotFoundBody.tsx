import Image from 'next/image';
import Link from 'next/link';

import { NotFoundSearch } from '@/components/NotFoundSearch';

/**
 * Miolo da página 404 (título, texto, busca e links), usado no endereço que
 * não existe (src/app/not-found.tsx, fora da loja) e no produto que não
 * existe (src/app/(shop)/not-found.tsx, dentro da loja). A lua grande e
 * apagada no fundo é a mesma do login/cadastro, centralizada atrás do texto.
 */
export function NotFoundMoon() {
  return (
    <Image
      src="/logo-moon-transparent.png"
      alt=""
      width={400}
      height={400}
      aria-hidden="true"
      className="pointer-events-none absolute top-1/2 left-1/2 h-auto w-[86vw] max-w-[560px] -translate-x-1/2 -translate-y-1/2 object-contain opacity-[0.06] select-none dark:opacity-[0.05]"
    />
  );
}

export function NotFoundBody() {
  return (
    <>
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
    </>
  );
}
