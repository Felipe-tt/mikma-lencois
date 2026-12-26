import type { Metadata } from 'next';
import Link from 'next/link';

import { BrandLogo } from '@/components/BrandLogo';
import { NotFoundBody, NotFoundMoon } from '@/components/NotFoundBody';
import { getStoreSettings } from '@/lib/settings/settings';

export const metadata: Metadata = {
  title: 'Página não encontrada',
  robots: { index: false, follow: true },
};

// No endereço que não existe, fica fora do layout da loja (sem header/
// rodapé), então traz o próprio logo pra pessoa ter por onde voltar. O
// produto que não existe (/produtos/xyz) usa o (shop)/not-found.tsx, dentro
// da loja, que já tem logo, rodapé e o <main>. Aqui o <main> é próprio:
// sem ele a página não tinha landmark principal e o leitor de tela não
// achava o conteúdo.
export default async function NotFound() {
  const s = await getStoreSettings();

  return (
    <div className="bg-paper relative flex min-h-screen flex-col overflow-hidden">
      <NotFoundMoon />

      <header className="container-shop relative z-10 pt-8 sm:pt-10">
        <Link href="/" aria-label="Página inicial" className="inline-block">
          <BrandLogo alt="Mikma" className="h-8 w-auto object-contain" />
        </Link>
      </header>

      <main className="relative z-10 flex flex-1 animate-fade-up flex-col items-center justify-center px-6 py-16 text-center">
        <NotFoundBody />
      </main>

      <footer className="relative z-10 pb-8 text-center text-[12px] text-faint">
        {s.storeName || 'Mikma Lençóis'} · {s.storeCity || 'Blumenau, SC'}
      </footer>
    </div>
  );
}
